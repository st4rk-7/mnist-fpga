`timescale 1ns / 1ps

// vga_ctrl.v - 640x480 @ 60 Hz demo screen, 25 MHz pixel tick (100 MHz / 4).
//
//   +--------------------------------------------------+
//   |   [ 28x28 input image ]        [ big predicted  ] |
//   |   [   drawn 8x larger  ]       [  digit (7-seg) ] |
//   |                                                    |
//   |   | | |||  | ||| |  ||  ...   32 hidden-neuron bars |
//   +--------------------------------------------------+
//
// Colours: border/digit cyan = waiting, green = correct, red = wrong,
// yellow = result for an image drawn on the laptop (no true label to compare).
module vga_ctrl (
    input  wire         clk,          // 100 MHz system clock
    input  wire         rst_n,
    input  wire [3:0]   img_sel,      // image index 0..15 (0 in draw mode)
    input  wire         draw_mode,    // 1 = showing the laptop drawing
    input  wire         pred_valid,   // 1 after inference finishes
    input  wire         pred_correct, // 1 if prediction == true label
    input  wire [3:0]   pred_digit,   // predicted digit 0..9
    input  wire [255:0] hidden_flat,  // 32 hidden values, hidden[k] = [8k +: 8]
    output wire [13:0]  vga_addr,     // to image memory port B
    input  wire [7:0]   vga_pixel,    // pixel 0..127 (1-clock BRAM latency)
    output reg  [3:0]   vga_r,
    output reg  [3:0]   vga_g,
    output reg  [3:0]   vga_b,
    output reg          vga_hs,
    output reg          vga_vs
);

    // 640x480 @ 60 Hz standard timing constants
    localparam [9:0] H_VIS   = 10'd640;
    localparam [9:0] H_FP    = 10'd16;
    localparam [9:0] H_SP    = 10'd96;
    localparam [9:0] H_TOTAL = 10'd800;

    localparam [9:0] V_VIS   = 10'd480;
    localparam [9:0] V_FP    = 10'd10;
    localparam [9:0] V_SP    = 10'd2;
    localparam [9:0] V_TOTAL = 10'd525;

    // Input image: 28x28 drawn 8x larger (224x224)
    localparam [9:0] BOX_X0  = 10'd64;
    localparam [9:0] BOX_X1  = 10'd288;
    localparam [9:0] BOX_Y0  = 10'd48;
    localparam [9:0] BOX_Y1  = 10'd272;
    localparam [9:0] BORDER  = 10'd4;

    // Predicted digit: 7-segment glyph, 160 wide x 224 tall, segments 24 thick
    localparam [9:0] GX0     = 10'd400;
    localparam [9:0] GY0     = 10'd48;
    localparam [9:0] GW      = 10'd160;
    localparam [9:0] GH      = 10'd224;
    localparam [9:0] GT      = 10'd24;

    // Hidden bars: 32 slots, 16 px apart, 12 px wide, up to 128 px tall
    localparam [9:0] BAR_X0  = 10'd64;
    localparam [9:0] BAR_X1  = 10'd576;   // 64 + 32 * 16
    localparam [9:0] BAR_BASE = 10'd456;  // bottom line of the bars
    localparam [9:0] BAR_TOP = 10'd328;   // BAR_BASE - 128

    reg [1:0] pix_div;
    wire      pix_tick;
    reg [9:0] h_cnt;
    reg [9:0] v_cnt;

    assign pix_tick = (pix_div == 2'd3);

    always @(posedge clk) begin
        if (!rst_n) begin
            pix_div <= 2'd0;
            h_cnt   <= 10'd0;
            v_cnt   <= 10'd0;
        end else begin
            pix_div <= pix_div + 2'd1;

            if (pix_tick) begin
                if (h_cnt == H_TOTAL - 10'd1) begin
                    h_cnt <= 10'd0;
                    if (v_cnt == V_TOTAL - 10'd1)
                        v_cnt <= 10'd0;
                    else
                        v_cnt <= v_cnt + 10'd1;
                end else begin
                    h_cnt <= h_cnt + 10'd1;
                end
            end
        end
    end

    // ---------------- input image box ----------------
    wire visible   = (h_cnt < H_VIS) && (v_cnt < V_VIS);
    wire in_box    = (h_cnt >= BOX_X0) && (h_cnt < BOX_X1) &&
                     (v_cnt >= BOX_Y0) && (v_cnt < BOX_Y1);
    wire in_border = !in_box &&
                     (h_cnt >= BOX_X0 - BORDER) && (h_cnt < BOX_X1 + BORDER) &&
                     (v_cnt >= BOX_Y0 - BORDER) && (v_cnt < BOX_Y1 + BORDER);

    wire [9:0] dx  = h_cnt - BOX_X0;
    wire [9:0] dy  = v_cnt - BOX_Y0;
    wire [4:0] col = dx[7:3];   // dx / 8 (0..27)
    wire [4:0] row = dy[7:3];   // dy / 8 (0..27)

    // Address settles in cycle 0 of each 4-cycle pixel period; BRAM data arrives
    // in cycle 1, ready well before pix_tick (cycle 3) latches the outputs.
    assign vga_addr = in_box ?
        ((img_sel * 14'd784) + ({9'd0, row} * 14'd28) + {9'd0, col}) : 14'd0;

    // ---------------- predicted-digit glyph ----------------
    wire [9:0] gx = h_cnt - GX0;
    wire [9:0] gy = v_cnt - GY0;
    wire in_glyph = (h_cnt >= GX0) && (h_cnt < GX0 + GW) &&
                    (v_cnt >= GY0) && (v_cnt < GY0 + GH);

    // Segment shapes inside the glyph: a top, b/c right, d bottom, e/f left, g middle
    wire seg_a = (gx >= GT) && (gx < GW - GT) && (gy < GT);
    wire seg_b = (gx >= GW - GT) && (gy >= GT) && (gy < GH / 2);
    wire seg_c = (gx >= GW - GT) && (gy >= GH / 2) && (gy < GH - GT);
    wire seg_d = (gx >= GT) && (gx < GW - GT) && (gy >= GH - GT);
    wire seg_e = (gx < GT) && (gy >= GH / 2) && (gy < GH - GT);
    wire seg_f = (gx < GT) && (gy >= GT) && (gy < GH / 2);
    wire seg_g = (gx >= GT) && (gx < GW - GT) &&
                 (gy >= GH / 2 - GT / 2) && (gy < GH / 2 + GT / 2);

    // Which segments the digit lights, active-high {g,f,e,d,c,b,a}
    reg [6:0] lit;
    always @(*) begin
        case (pred_digit)
            4'd0: lit = 7'h3F;  4'd1: lit = 7'h06;  4'd2: lit = 7'h5B;  4'd3: lit = 7'h4F;
            4'd4: lit = 7'h66;  4'd5: lit = 7'h6D;  4'd6: lit = 7'h7D;  4'd7: lit = 7'h07;
            4'd8: lit = 7'h7F;  4'd9: lit = 7'h6F;
            default: lit = 7'h40;   // dash
        endcase
    end

    wire on_shape = in_glyph && (seg_a | seg_b | seg_c | seg_d | seg_e | seg_f | seg_g);
    wire on_lit   = in_glyph && pred_valid &&
                    ((seg_a & lit[0]) | (seg_b & lit[1]) | (seg_c & lit[2]) | (seg_d & lit[3]) |
                     (seg_e & lit[4]) | (seg_f & lit[5]) | (seg_g & lit[6]));

    // ---------------- hidden-neuron bars ----------------
    wire [9:0] bx      = h_cnt - BAR_X0;
    wire [4:0] bar_k   = bx[8:4];                // which neuron (0..31)
    wire       in_slot = (h_cnt >= BAR_X0) && (h_cnt < BAR_X1) && (bx[3:0] < 4'd12) &&
                         (v_cnt >= BAR_TOP) && (v_cnt < BAR_BASE);
    wire [7:0] bar_val = hidden_flat[bar_k * 8 +: 8];
    wire [9:0] bar_h   = BAR_BASE - v_cnt;       // 1..128 inside the slot
    // Height = 4 x value, capped at 128: real hidden values are mostly 0..47.
    wire       in_bar  = in_slot && ({bar_val, 2'b00} >= bar_h);

    // Status colour: cyan waiting, yellow drawn-image result, green correct, red wrong
    wire [11:0] status_rgb = !pred_valid  ? 12'h0AF :
                             draw_mode    ? 12'hFD0 :
                             pred_correct ? 12'h0F0 : 12'hF00;

    // Register VGA outputs on pix_tick so RGB and sync signals stay aligned
    always @(posedge clk) begin
        if (!rst_n) begin
            vga_hs <= 1'b1;
            vga_vs <= 1'b1;
            vga_r  <= 4'd0;
            vga_g  <= 4'd0;
            vga_b  <= 4'd0;
        end else if (pix_tick) begin
            vga_hs <= ~((h_cnt >= H_VIS + H_FP) && (h_cnt < H_VIS + H_FP + H_SP));
            vga_vs <= ~((v_cnt >= V_VIS + V_FP) && (v_cnt < V_VIS + V_FP + V_SP));

            if (!visible) begin
                {vga_r, vga_g, vga_b} <= 12'h000;
            end else if (in_box) begin
                // Pixel is 0..127 ([6:0]); top 4 bits give 0..15 grayscale
                vga_r <= vga_pixel[6:3];
                vga_g <= vga_pixel[6:3];
                vga_b <= vga_pixel[6:3];
            end else if (in_border || on_lit) begin
                {vga_r, vga_g, vga_b} <= status_rgb;
            end else if (on_shape) begin
                {vga_r, vga_g, vga_b} <= 12'h223;   // unlit segment, dim outline
            end else if (in_bar) begin
                {vga_r, vga_g, vga_b} <= 12'hFA2;   // amber = neuron activity
            end else if (in_slot) begin
                {vga_r, vga_g, vga_b} <= 12'h223;   // empty part of a bar slot
            end else begin
                {vga_r, vga_g, vga_b} <= 12'h112;   // dark slate background
            end
        end
    end

endmodule
