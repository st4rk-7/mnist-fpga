`timescale 1ns / 1ps

// nexys_top.v - Full Nexys A7-100T board wrapper for the MNIST accelerator.
// Connects switches, push-buttons, LEDs, 7-segment display, and 640x480 VGA
// around rtl/top.v and rtl/rom_label.v.
module nexys_top #(
    parameter DEBOUNCE_CYCLES   = 20'd1_000_000,
    parameter SEG_REFRESH_MSB   = 19
) (
    input  wire       CLK100MHZ,
    input  wire       CPU_RESETN,
    input  wire       BTNC,
    input  wire [3:0] SW,
    output wire [1:0] LED,
    output wire [6:0] SEG,
    output wire       DP,
    output wire [7:0] AN,
    output wire [3:0] VGA_R,
    output wire [3:0] VGA_G,
    output wire [3:0] VGA_B,
    output wire       VGA_HS,
    output wire       VGA_VS
);

    wire        start_pulse;
    wire        btn_clean_unused;
    wire [3:0]  digit;
    wire        busy;
    wire        done;
    wire [3:0]  true_label;
    wire [13:0] vga_addr;
    wire [7:0]  vga_pixel;

    reg  [3:0]  sw_prev;
    reg         done_latched;
    reg         correct_latched;
    reg  [3:0]  pred_latched;

    // Debounce BTNC to produce a clean 1-clock start pulse
    debounce #(
        .COUNT_MAX(DEBOUNCE_CYCLES)
    ) u_db (
        .clk       (CLK100MHZ),
        .rst_n     (CPU_RESETN),
        .btn_in    (BTNC),
        .btn_clean (btn_clean_unused),
        .btn_pulse (start_pulse)
    );

    // Core MNIST accelerator (Port B of rom_image feeds VGA)
    top u_top (
        .clk       (CLK100MHZ),
        .rst_n     (CPU_RESETN),
        .start     (start_pulse),
        .img_sel   (SW),
        .vga_addr  (vga_addr),
        .vga_pixel (vga_pixel),
        .digit     (digit),
        .busy      (busy),
        .done      (done)
    );

    // True label lookup for 7-segment and LED[1] ("correct")
    rom_label u_lbl (
        .clk  (CLK100MHZ),
        .addr (SW),
        .data (true_label)
    );

    // Latch result on 1-clock done pulse; clear when starting or changing SW
    always @(posedge CLK100MHZ) begin
        if (!CPU_RESETN) begin
            sw_prev         <= 4'd0;
            done_latched    <= 1'b0;
            correct_latched <= 1'b0;
            pred_latched    <= 4'd0;
        end else begin
            sw_prev <= SW;
            if (start_pulse || (SW != sw_prev)) begin
                done_latched    <= 1'b0;
                correct_latched <= 1'b0;
            end else if (done) begin
                done_latched    <= 1'b1;
                correct_latched <= (digit == true_label);
                pred_latched    <= digit;
            end
        end
    end

    // LED0 = done, LED1 = prediction is correct
    assign LED[0] = done_latched;
    assign LED[1] = correct_latched;

    // 7-segment display: "<img_num> - t <true_label> - P <pred_digit>"
    seven_seg #(
        .REFRESH_MSB(SEG_REFRESH_MSB)
    ) u_seg (
        .clk        (CLK100MHZ),
        .rst_n      (CPU_RESETN),
        .img_sel    (SW),
        .true_label (true_label),
        .pred_digit (pred_latched),
        .pred_valid (done_latched),
        .an         (AN),
        .seg        (SEG),
        .dp         (DP)
    );

    // 640x480 @ 60 Hz VGA controller showing 8x scaled MNIST digit
    vga_ctrl u_vga (
        .clk          (CLK100MHZ),
        .rst_n        (CPU_RESETN),
        .img_sel      (SW),
        .pred_valid   (done_latched),
        .pred_correct (correct_latched),
        .vga_addr     (vga_addr),
        .vga_pixel    (vga_pixel),
        .vga_r        (VGA_R),
        .vga_g        (VGA_G),
        .vga_b        (VGA_B),
        .vga_hs       (VGA_HS),
        .vga_vs       (VGA_VS)
    );

endmodule
