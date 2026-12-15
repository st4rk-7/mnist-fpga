`timescale 1ns / 1ps

// controller.v - Moore FSM that runs the 784 -> 32 -> 10 network.
// It makes only addresses and control pulses. The maths is in mac, relu_clip, argmax.
//
// Block RAM data arrives ONE clock after its address, so:
//   - acc_en uses data_valid_d ("an address was sent last clock"),
//   - each MAC state needs one extra "drain" clock (input_count = 784 or 32)
//     to add the last product. The address sent in that clock is never used.
//   - the next bias address is sent one clock early (in IDLE, L1_STORE, ARGMAX).
module controller (
    input  wire        clk,
    input  wire        rst_n,
    input  wire        start,
    input  wire [3:0]  img_sel,

    output reg         layer,        // 0 = layer 1 (pixels), 1 = layer 2 (hidden)
    output reg  [14:0] w_addr,
    output reg  [5:0]  b_addr,
    output reg  [13:0] px_addr,
    output reg  [4:0]  h_addr,
    output reg         h_we,

    output reg         load_bias,
    output reg         acc_en,
    output reg         score_valid,
    output reg  [3:0]  out_idx,

    output reg         busy,
    output reg         done
);

    localparam [3:0] IDLE     = 4'd0,
                     L1_BIAS  = 4'd1,
                     L1_MAC   = 4'd2,
                     L1_STORE = 4'd3,
                     L2_BIAS  = 4'd4,
                     L2_MAC   = 4'd5,
                     ARGMAX   = 4'd6,
                     DONE     = 4'd7;

    reg [3:0]  state, next_state;
    reg [9:0]  input_count;    // next input to read: 0..784 (layer 1) or 0..32 (layer 2)
    reg [4:0]  hidden_count;   // hidden neuron 0..31
    reg [3:0]  output_count;   // output digit 0..9
    reg [14:0] weight_count;   // weight ROM address 0..25,407 (frozen order)
    reg [13:0] image_base;     // img_sel * 784, saved at start
    reg        data_valid_d;   // 1 = ROM data on the bus now is a real input

    // Number of inputs in the current layer.
    wire [9:0] n_inputs = (state == L2_MAC) ? 10'd32 : 10'd784;

    // ---------------- counters (sequential) ----------------
    always @(posedge clk or negedge rst_n) begin
        if (!rst_n) begin
            state        <= IDLE;
            input_count  <= 10'd0;
            hidden_count <= 5'd0;
            output_count <= 4'd0;
            weight_count <= 15'd0;
            image_base   <= 14'd0;
            data_valid_d <= 1'b0;
        end else begin
            state <= next_state;

            case (state)
                IDLE: if (start) begin
                    hidden_count <= 5'd0;
                    output_count <= 4'd0;
                    weight_count <= 15'd0;
                    // img_sel * 784, with 784 = 512 + 256 + 16: shifts are wires, so only 2 adders
                    image_base   <= (img_sel << 9) + (img_sel << 8) + (img_sel << 4);
                end

                L1_BIAS, L2_BIAS: begin        // input 0 is requested in this clock
                    input_count  <= 10'd1;
                    weight_count <= weight_count + 1'b1;
                    data_valid_d <= 1'b1;
                end

                L1_MAC, L2_MAC: begin          // request the next input, or drain
                    data_valid_d <= (input_count < n_inputs);
                    if (input_count < n_inputs) begin
                        input_count  <= input_count + 1'b1;
                        weight_count <= weight_count + 1'b1;
                    end
                end

                L1_STORE: if (hidden_count != 5'd31) hidden_count <= hidden_count + 1'b1;
                ARGMAX:   if (output_count != 4'd9)  output_count <= output_count + 1'b1;
                default: ;
            endcase
        end
    end

    // ---------------- next state (combinational) ----------------
    always @(*) begin
        next_state = state;
        case (state)
            IDLE:     if (start) next_state = L1_BIAS;
            L1_BIAS:  next_state = L1_MAC;
            L1_MAC:   if (input_count == 10'd784) next_state = L1_STORE;
            L1_STORE: next_state = (hidden_count == 5'd31) ? L2_BIAS : L1_BIAS;
            L2_BIAS:  next_state = L2_MAC;
            L2_MAC:   if (input_count == 10'd32) next_state = ARGMAX;
            ARGMAX:   next_state = (output_count == 4'd9) ? DONE : L2_BIAS;
            DONE:     next_state = IDLE;
            default:  next_state = IDLE;
        endcase
    end

    // ---------------- Moore outputs (combinational) ----------------
    always @(*) begin
        // defaults: every output gets a value on every path (no latches)
        layer       = 1'b0;
        w_addr      = weight_count;
        b_addr      = 6'd0;
        px_addr     = image_base;
        h_addr      = 5'd0;
        h_we        = 1'b0;
        load_bias   = 1'b0;
        acc_en      = 1'b0;
        score_valid = 1'b0;
        out_idx     = output_count;
        busy        = 1'b1;
        done        = 1'b0;

        case (state)
            IDLE: busy = 1'b0;                           // b_addr 0 = first bias

            L1_BIAS: begin
                b_addr    = {1'b0, hidden_count};
                load_bias = 1'b1;
            end

            L1_MAC: begin
                acc_en  = data_valid_d;
                px_addr = image_base + input_count;
            end

            L1_STORE: begin
                h_addr = hidden_count;
                h_we   = 1'b1;
                b_addr = {1'b0, hidden_count} + 1'b1;   // next bias (31 + 1 = 32 = layer 2)
            end

            L2_BIAS: begin
                layer     = 1'b1;
                b_addr    = 6'd32 + output_count;
                load_bias = 1'b1;
            end

            L2_MAC: begin
                layer  = 1'b1;
                acc_en = data_valid_d;
                h_addr = input_count[4:0];
            end

            ARGMAX: begin
                layer       = 1'b1;
                score_valid = 1'b1;
                b_addr      = 6'd33 + output_count;     // next layer-2 bias
            end

            DONE: begin
                busy = 1'b0;
                done = 1'b1;
            end

            default: busy = 1'b0;
        endcase
    end

endmodule
