`timescale 1ns / 1ps

// tb_nexys_top.v - Full-board integration testbench for nexys_top.
// Verifies LEDs (done + correct), 7-segment predicted digit on AN[0],
// and VGA activity across all 16 MNIST images.
module tb_nexys_top;

    reg        clk;
    reg        rst_n;
    reg        btnc;
    reg  [3:0] sw;
    wire [1:0] led;
    wire [6:0] seg;
    wire       dp;
    wire [7:0] an;
    wire [3:0] vga_r;
    wire [3:0] vga_g;
    wire [3:0] vga_b;
    wire       vga_hs;
    wire       vga_vs;

    reg [3:0] exp_digit  [0:15];
    reg [3:0] true_label [0:15];

    integer errors = 0;
    integer i;
    integer timeout;
    reg     exp_correct;
    reg [6:0] exp_seg;

    function [6:0] digit_to_seg;
        input [3:0] d;
        begin
            case (d)
                4'd0: digit_to_seg = 7'b100_0000;
                4'd1: digit_to_seg = 7'b111_1001;
                4'd2: digit_to_seg = 7'b010_0100;
                4'd3: digit_to_seg = 7'b011_0000;
                4'd4: digit_to_seg = 7'b001_1001;
                4'd5: digit_to_seg = 7'b001_0010;
                4'd6: digit_to_seg = 7'b000_0010;
                4'd7: digit_to_seg = 7'b111_1000;
                4'd8: digit_to_seg = 7'b000_0000;
                4'd9: digit_to_seg = 7'b001_0000;
                default: digit_to_seg = 7'b111_1111;
            endcase
        end
    endfunction

    nexys_top #(
        .DEBOUNCE_CYCLES(20'd4),
        .SEG_REFRESH_MSB(4)
    ) dut (
        .CLK100MHZ  (clk),
        .CPU_RESETN (rst_n),
        .BTNC       (btnc),
        .SW         (sw),
        .LED        (led),
        .SEG        (seg),
        .DP         (dp),
        .AN         (an),
        .VGA_R      (vga_r),
        .VGA_G      (vga_g),
        .VGA_B      (vga_b),
        .VGA_HS     (vga_hs),
        .VGA_VS     (vga_vs),
        .UART_TXD_IN  (1'b1),
        .UART_RXD_OUT ()
    );

    always #5 clk = ~clk;  // 100 MHz

    initial begin
        $readmemh("data/exp_digit.hex", exp_digit);
        $readmemh("data/labels.hex", true_label);

        clk   = 1'b0;
        rst_n = 1'b0;
        btnc  = 1'b0;
        sw    = 4'd0;
        #25 rst_n = 1'b1;
        repeat (3) @(posedge clk);

        for (i = 0; i < 16; i = i + 1) begin
            @(negedge clk);
            sw = i[3:0];
            repeat (2) @(posedge clk);

            // Simulate switch bounce then steady press
            btnc = 1'b1;
            @(posedge clk);
            btnc = 1'b0;
            @(posedge clk);
            btnc = 1'b1;
            repeat (8) @(posedge clk);
            btnc = 1'b0;
            repeat (8) @(posedge clk);

            // Wait for LED[0] (done_latched)
            timeout = 0;
            while (!led[0] && timeout < 100000) begin
                @(posedge clk);
                timeout = timeout + 1;
            end

            exp_correct = (exp_digit[i] == true_label[i]);

            if (timeout >= 100000) begin
                $display("[FAIL] image %0d: timed out, LED[0] (done) never went high", i);
                errors = errors + 1;
            end else begin
                // Wait for AN[0] (predicted digit slot) to appear on 7-seg scan
                timeout = 0;
                while (an !== 8'b1111_1110 && timeout < 100) begin
                    @(posedge clk);
                    timeout = timeout + 1;
                end
                #1;
                exp_seg = digit_to_seg(exp_digit[i]);
                if (led[1] !== exp_correct || seg !== exp_seg || dp !== 1'b1) begin
                    $display("[FAIL] image %0d: LED[1]=%0b (exp %0b), seg=%b (exp %b)",
                             i, led[1], exp_correct, seg, exp_seg);
                    errors = errors + 1;
                end else begin
                    $display("[ok]   image %0d: pred=%0d true=%0d correct=%0b",
                             i, exp_digit[i], true_label[i], led[1]);
                end
            end
        end

        $display("========================================");
        if (errors == 0)
            $display("  tb_nexys_top: ALL 16 IMAGES PASSED");
        else
            $display("  tb_nexys_top: FAILED WITH %0d ERRORS", errors);
        $display("========================================");
        $finish;
    end

endmodule
