`timescale 1ns / 1ps

// btn_counter.v - press BTNC to count 0,1,2 ... F on the rightmost 7-segment digit.
//   SW0 = 1 : the press goes through debounce.v (from our mini-project) -> +1 per press
//   SW0 = 0 : the raw button edge is used -> contact bounce can add 2, 3, 4 ... per press
// LEDs LD3..LD0 show the same count in binary. CPU_RESETN sets the count back to 0.
//
// Keep the signal names below: the testbench and the tutorial's waveform figure
// read clean_pulse, raw_pulse, step and count.
module btn_counter #(
    parameter DEBOUNCE_CYCLES = 20'd1_000_000   // 10 ms at 100 MHz (testbench uses 4)
) (
    input  wire       CLK100MHZ,    // 100 MHz board clock
    input  wire       CPU_RESETN,   // red reset button, active-low
    input  wire       BTNC,         // centre push-button
    input  wire       SW0,          // 1 = debounce on, 0 = raw button
    output wire [3:0] LED,          // count in binary
    output reg  [6:0] SEG,          // segments {CG..CA}, active-low
    output wire       DP,           // decimal point, active-low
    output wire [7:0] AN            // digit enables, active-low
);

    wire       clean_pulse;         // 1-clock pulse per press, from debounce.v
    wire       raw_pulse;           // 1-clock pulse on every raw rising edge
    wire       step;                // the pulse that the counter uses
    reg  [3:0] count;               // 0..15, wraps after F

    // ---- Path 1: our mini-project debounce module (unchanged) ----
    debounce #(
        .COUNT_MAX(DEBOUNCE_CYCLES)
    ) u_db (
        .clk       (CLK100MHZ),
        .rst_n     (CPU_RESETN),
        .btn_in    (BTNC),
        .btn_clean (),              // not used here
        .btn_pulse (clean_pulse)
    );

    // ---- Path 2: no debounce, only a 2-FF synchroniser + edge detector ----
    reg raw_s0, raw_s1, raw_prev;
    always @(posedge CLK100MHZ) begin
        if (!CPU_RESETN) begin
            raw_s0   <= 1'b0;
            raw_s1   <= 1'b0;
            raw_prev <= 1'b0;
        end else begin
            raw_s0   <= BTNC;
            raw_s1   <= raw_s0;
            raw_prev <= raw_s1;
        end
    end

    // ---- Raw edge detector: 1 for one clock when the button goes 0 -> 1 ----
    // Same idea as btn_pulse in debounce.v.            -> 1 NOT gate + 1 AND gate
    assign raw_pulse = raw_s1 & ~raw_prev;

    // ---- Choose the path: SW0 = 1 debounced, SW0 = 0 raw ----   -> 2-to-1 MUX
    assign step = SW0 ? clean_pulse : raw_pulse;

    // ---- 4-bit counter: sync reset to 0, +1 on every step pulse ----
    //                                          -> 4 flip-flops + a 4-bit adder
    always @(posedge CLK100MHZ) begin
        if (!CPU_RESETN) count <= 4'd0;          // reset button pressed (active-low)
        else if (step)   count <= count + 4'd1;  // F + 1 wraps to 0 (4 bits)
    end

    // ---- Outputs that need no logic ----                    -> wires only
    assign LED = count;            // LD3..LD0 = count in binary
    assign AN  = 8'b1111_1110;     // only AN0 = 0 -> rightmost digit on
    assign DP  = 1'b1;             // decimal point off (active-low)

    // ---- Hex -> 7-segment decoder (same table as sw_display.v) ----
    // 0 = segment on. Bit order {CG,CF,CE,CD,CC,CB,CA}.   -> a few LUTs, no flip-flops
    always @(*) begin
        case (count)
            4'h0: SEG = 7'b1000000;
            4'h1: SEG = 7'b1111001;
            4'h2: SEG = 7'b0100100;
            4'h3: SEG = 7'b0110000;
            4'h4: SEG = 7'b0011001;
            4'h5: SEG = 7'b0010010;
            4'h6: SEG = 7'b0000010;
            4'h7: SEG = 7'b1111000;
            4'h8: SEG = 7'b0000000;
            4'h9: SEG = 7'b0010000;
            4'hA: SEG = 7'b0001000;
            4'hB: SEG = 7'b0000011;
            4'hC: SEG = 7'b1000110;
            4'hD: SEG = 7'b0100001;
            4'hE: SEG = 7'b0000110;
            default: SEG = 7'b0001110;   // 4'hF; default also stops a latch
        endcase
    end

endmodule
