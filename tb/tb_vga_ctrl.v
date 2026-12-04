`timescale 1ns / 1ps

module tb_vga_ctrl;

    reg         clk;
    reg         rst_n;
    reg  [3:0]  img_sel;
    reg         pred_valid;
    reg         pred_correct;
    wire [13:0] vga_addr;
    wire [7:0]  vga_pixel;
    wire [3:0]  vga_r;
    wire [3:0]  vga_g;
    wire [3:0]  vga_b;
    wire        vga_hs;
    wire        vga_vs;

    integer errors = 0;
    integer cyc;
    integer hs_low_ticks = 0;
    integer vs_low_ticks = 0;
    integer nonzero_box_pixels = 0;
    integer green_border_pixels = 0;

    rom_image u_im (
        .clk    (clk),
        .addr_a (14'd0),
        .data_a (),
        .addr_b (vga_addr),
        .data_b (vga_pixel)
    );

    vga_ctrl dut (
        .clk          (clk),
        .rst_n        (rst_n),
        .img_sel      (img_sel),
        .pred_valid   (pred_valid),
        .pred_correct (pred_correct),
        .vga_addr     (vga_addr),
        .vga_pixel    (vga_pixel),
        .vga_r        (vga_r),
        .vga_g        (vga_g),
        .vga_b        (vga_b),
        .vga_hs       (vga_hs),
        .vga_vs       (vga_vs)
    );

    always #5 clk = ~clk;

    // Run one full 640x480 frame (800 * 525 * 4 = 1,680,000 100 MHz clocks)
    initial begin
        clk          = 1'b0;
        rst_n        = 1'b0;
        img_sel      = 4'd0;
        pred_valid   = 1'b1;
        pred_correct = 1'b1;

        #20 rst_n = 1'b1;

        for (cyc = 0; cyc < 1680000; cyc = cyc + 1) begin
            @(posedge clk);
            #1;
            if ((cyc % 4) == 0) begin
                if (!vga_hs) hs_low_ticks = hs_low_ticks + 1;
                if (!vga_vs) vs_low_ticks = vs_low_ticks + 1;
                if (vga_r == 4'd0 && vga_g == 4'd15 && vga_b == 4'd0)
                    green_border_pixels = green_border_pixels + 1;
                if (vga_r == vga_g && vga_g == vga_b && vga_r > 4'd1)
                    nonzero_box_pixels = nonzero_box_pixels + 1;
            end
        end

        // Expect 525 lines * 96 H_SP = 50400 HSYNC low ticks
        if (hs_low_ticks !== 50400) begin
            $display("FAIL: expected 50400 HSYNC low pixel ticks per frame, got %0d", hs_low_ticks);
            errors = errors + 1;
        end
        // Expect 2 lines * 800 H_TOTAL = 1600 VSYNC low ticks
        if (vs_low_ticks !== 1600) begin
            $display("FAIL: expected 1600 VSYNC low pixel ticks per frame, got %0d", vs_low_ticks);
            errors = errors + 1;
        end
        if (green_border_pixels == 0) begin
            $display("FAIL: no green border pixels rendered");
            errors = errors + 1;
        end
        if (nonzero_box_pixels == 0) begin
            $display("FAIL: no nonzero MNIST digit pixels rendered inside box");
            errors = errors + 1;
        end

        if (errors == 0)
            $display("PASS: tb_vga_ctrl 1 full frame verified (HS=%0d, VS=%0d, border=%0d, digit_px=%0d)",
                     hs_low_ticks, vs_low_ticks, green_border_pixels, nonzero_box_pixels);
        else
            $display("FAIL: tb_vga_ctrl failed with %0d error(s)", errors);

        $finish;
    end

endmodule
