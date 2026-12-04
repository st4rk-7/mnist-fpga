`timescale 1ns / 1ps

// vga_ctrl.v - 640x480 @ 60 Hz VGA controller using a 25 MHz pixel tick (100 MHz / 4).
// Reads the selected 28x28 image from rom_image port B and draws it 8x larger (224x224)
// centered on screen with a status border (cyan = idle, green = correct, red = wrong).
module vga_ctrl (
    input  wire        clk,          // 100 MHz system clock
    input  wire        rst_n,
    input  wire [3:0]  img_sel,      // image index 0..15
    input  wire        pred_valid,   // 1 after inference finishes
    input  wire        pred_correct, // 1 if prediction == true label
    output wire [13:0] vga_addr,     // to rom_image port B
    input  wire [7:0]  vga_pixel,    // pixel intensity 0..127 (1-clock BRAM latency)
    output reg  [3:0]  vga_r,
    output reg  [3:0]  vga_g,
    output reg  [3:0]  vga_b,
    output reg         vga_hs,
    output reg         vga_vs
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

    // 8x scaled 28x28 box (224x224) centered at (208, 128)
    localparam [9:0] BOX_X0  = 10'd208;
    localparam [9:0] BOX_X1  = 10'd432;
    localparam [9:0] BOX_Y0  = 10'd128;
    localparam [9:0] BOX_Y1  = 10'd352;
    localparam [9:0] BORDER  = 10'd4;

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
                    if (v_cnt == V_TOTAL - 10'd1) begin
                        v_cnt <= 10'd0;
                    end else begin
                        v_cnt <= v_cnt + 10'd1;
                    end
                end else begin
                    h_cnt <= h_cnt + 10'd1;
                end
            end
        end
    end

    // Region checks for current (h_cnt, v_cnt)
    wire visible;
    wire in_box;
    wire in_border;

    assign visible = (h_cnt < H_VIS) && (v_cnt < V_VIS);
    assign in_box  = (h_cnt >= BOX_X0) && (h_cnt < BOX_X1) &&
                     (v_cnt >= BOX_Y0) && (v_cnt < BOX_Y1);
    assign in_border = !in_box &&
                       (h_cnt >= BOX_X0 - BORDER) && (h_cnt < BOX_X1 + BORDER) &&
                       (v_cnt >= BOX_Y0 - BORDER) && (v_cnt < BOX_Y1 + BORDER);

    // 28x28 coordinate inside the 8x scaled box
    wire [9:0] dx;
    wire [9:0] dy;
    wire [4:0] col;
    wire [4:0] row;

    assign dx  = h_cnt - BOX_X0;
    assign dy  = v_cnt - BOX_Y0;
    assign col = dx[7:3];  // dx / 8 (0..27)
    assign row = dy[7:3];  // dy / 8 (0..27)

    // Address settles in cycle 0 of each 4-cycle pixel period; BRAM data arrives
    // in cycle 1, ready well before pix_tick (cycle 3) latches the outputs.
    assign vga_addr = in_box ?
        ((img_sel * 14'd784) + ({9'd0, row} * 14'd28) + {9'd0, col}) : 14'd0;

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
                vga_r <= 4'd0;
                vga_g <= 4'd0;
                vga_b <= 4'd0;
            end else if (in_box) begin
                // Pixel is 0..127 ([6:0]); top 4 bits give 0..15 grayscale
                vga_r <= vga_pixel[6:3];
                vga_g <= vga_pixel[6:3];
                vga_b <= vga_pixel[6:3];
            end else if (in_border) begin
                if (!pred_valid) begin
                    vga_r <= 4'd0;
                    vga_g <= 4'd10;
                    vga_b <= 4'd15;
                end else if (pred_correct) begin
                    vga_r <= 4'd0;
                    vga_g <= 4'd15;
                    vga_b <= 4'd0;
                end else begin
                    vga_r <= 4'd15;
                    vga_g <= 4'd0;
                    vga_b <= 4'd0;
                end
            end else begin
                // Subtle dark slate background
                vga_r <= 4'd1;
                vga_g <= 4'd1;
                vga_b <= 4'd2;
            end
        end
    end

endmodule
