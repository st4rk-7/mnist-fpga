`timescale 1ns / 1ps

// nexys_top.v - Full Nexys A7-100T board wrapper for the MNIST accelerator.
// Connects switches, push-button, LEDs, 7-segment display, 640x480 VGA and the
// USB-UART around rtl/top.v.
//
// Two ways to run the network:
//   1. Stored image: pick 0..15 on SW3..SW0, press BTNC.
//   2. Drawn image : draw in python/draw_ui.py and press Connect. Each drawing
//      arrives over the UART, runs automatically, and the 32 hidden values plus
//      the digit are sent back to the laptop. Moving a switch or pressing BTNC
//      goes back to the stored images.
module nexys_top #(
    parameter DEBOUNCE_CYCLES   = 20'd1_000_000,
    parameter SEG_REFRESH_MSB   = 19,
    parameter CLKS_PER_BIT      = 868          // 100 MHz / 115200 baud
) (
    input  wire       CLK100MHZ,
    input  wire       CPU_RESETN,
    input  wire       BTNC,
    input  wire [3:0] SW,
    input  wire       UART_TXD_IN,             // laptop -> FPGA
    output wire       UART_RXD_OUT,            // FPGA -> laptop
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

    wire        btn_pulse;
    wire        btn_clean_unused;
    wire [3:0]  digit;
    wire        busy;
    wire        done;
    wire [3:0]  true_label;
    wire [13:0] vga_addr;
    wire [7:0]  vga_pixel;

    wire        draw_we;
    wire [9:0]  draw_waddr;
    wire [7:0]  draw_wdata;
    wire        frame_done;
    wire        hid_we;
    wire [4:0]  hid_addr;
    wire [7:0]  hid_data;

    reg  [3:0]  sw_prev;
    reg         draw_mode;
    reg         run_pending;
    reg         done_latched;
    reg         correct_latched;
    reg  [3:0]  pred_latched;
    reg  [7:0]  hidden [0:31];

    // Debounce BTNC to produce a clean 1-clock pulse
    debounce #(
        .COUNT_MAX(DEBOUNCE_CYCLES)
    ) u_db (
        .clk       (CLK100MHZ),
        .rst_n     (CPU_RESETN),
        .btn_in    (BTNC),
        .btn_clean (btn_clean_unused),
        .btn_pulse (btn_pulse)
    );

    // A new drawing waits until the accelerator is idle, then starts it.
    // (The controller only accepts start in IDLE, not in BUSY or DONE.)
    wire run_drawn = run_pending && !busy && !done;
    wire start     = btn_pulse || run_drawn;

    // Drawn image is always at address 0, so show/run it as image 0.
    wire [3:0] img_sel = draw_mode ? 4'd0 : SW;

    always @(posedge CLK100MHZ) begin
        if (!CPU_RESETN) begin
            sw_prev     <= 4'd0;
            draw_mode   <= 1'b0;
            run_pending <= 1'b0;
        end else begin
            sw_prev <= SW;

            if (frame_done)
                draw_mode <= 1'b1;
            else if (btn_pulse || (SW != sw_prev))
                draw_mode <= 1'b0;

            if (frame_done)
                run_pending <= 1'b1;
            else if (run_drawn || btn_pulse)
                run_pending <= 1'b0;
        end
    end

    // Core MNIST accelerator (port B of the image memory feeds VGA)
    top u_top (
        .clk        (CLK100MHZ),
        .rst_n      (CPU_RESETN),
        .start      (start),
        .img_sel    (img_sel),
        .vga_addr   (vga_addr),
        .vga_pixel  (vga_pixel),
        .draw_mode  (draw_mode),
        .draw_we    (draw_we),
        .draw_waddr (draw_waddr),
        .draw_wdata (draw_wdata),
        .hid_we     (hid_we),
        .hid_addr   (hid_addr),
        .hid_data   (hid_data),
        .digit      (digit),
        .busy       (busy),
        .done       (done)
    );

    // Keep a copy of the 32 hidden values for the VGA bars and the UART reply
    always @(posedge CLK100MHZ) begin
        if (hid_we)
            hidden[hid_addr] <= hid_data;
    end

    wire [255:0] hidden_flat;
    genvar k;
    generate
        for (k = 0; k < 32; k = k + 1) begin : g_flat
            assign hidden_flat[k * 8 +: 8] = hidden[k];
        end
    endgenerate

    // USB-UART link to python/draw_ui.py
    uart_link #(
        .CLKS_PER_BIT(CLKS_PER_BIT)
    ) u_link (
        .clk         (CLK100MHZ),
        .rst_n       (CPU_RESETN),
        .rx          (UART_TXD_IN),
        .tx          (UART_RXD_OUT),
        .draw_we     (draw_we),
        .draw_waddr  (draw_waddr),
        .draw_wdata  (draw_wdata),
        .frame_done  (frame_done),
        .reply       (done && draw_mode),
        .hidden_flat (hidden_flat),
        .digit       (digit)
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
            done_latched    <= 1'b0;
            correct_latched <= 1'b0;
            pred_latched    <= 4'd0;
        end else if (start || (SW != sw_prev)) begin
            done_latched    <= 1'b0;
            correct_latched <= 1'b0;
        end else if (done) begin
            done_latched    <= 1'b1;
            correct_latched <= !draw_mode && (digit == true_label);
            pred_latched    <= digit;
        end
    end

    // LED0 = done, LED1 = prediction is correct (stored images only)
    assign LED[0] = done_latched;
    assign LED[1] = correct_latched;

    // 7-segment display: "<img_num> - t <true_label> - P <pred_digit>"
    seven_seg #(
        .REFRESH_MSB(SEG_REFRESH_MSB)
    ) u_seg (
        .clk        (CLK100MHZ),
        .rst_n      (CPU_RESETN),
        .img_sel    (SW),
        .draw_mode  (draw_mode),
        .true_label (true_label),
        .pred_digit (pred_latched),
        .pred_valid (done_latched),
        .an         (AN),
        .seg        (SEG),
        .dp         (DP)
    );

    // 640x480 @ 60 Hz demo screen: input image, predicted digit, hidden bars
    vga_ctrl u_vga (
        .clk          (CLK100MHZ),
        .rst_n        (CPU_RESETN),
        .img_sel      (img_sel),
        .draw_mode    (draw_mode),
        .pred_valid   (done_latched),
        .pred_correct (correct_latched),
        .pred_digit   (pred_latched),
        .hidden_flat  (hidden_flat),
        .vga_addr     (vga_addr),
        .vga_pixel    (vga_pixel),
        .vga_r        (VGA_R),
        .vga_g        (VGA_G),
        .vga_b        (VGA_B),
        .vga_hs       (VGA_HS),
        .vga_vs       (VGA_VS)
    );

endmodule
