`timescale 1ns / 1ps

// tb_uart_draw.v - End-to-end test of the "draw on laptop" path, acting as the laptop:
//   1. send a broken half frame, then a full frame (0xFF + 784 pixels) over UART
//   2. the board must run the network on it by itself
//   3. read the 33-byte reply and compare it with Python's golden answers
// Uses real stored test images as the "drawings", so the expected hidden values
// and digit come from data/exp_hidden.hex and data/exp_digit.hex.
// Finally checks that moving a switch returns the board to stored-image mode.
module tb_uart_draw;

    localparam CPB = 16;                 // fast UART for simulation (real board: 868)

    reg        clk = 1'b0;
    reg        rst_n = 1'b0;
    reg        btnc = 1'b0;
    reg  [3:0] sw = 4'd0;
    reg        rx_line = 1'b1;           // laptop -> FPGA
    wire       tx_line;                  // FPGA -> laptop
    wire [1:0] led;
    wire [6:0] seg;
    wire       dp;
    wire [7:0] an;
    wire [3:0] vga_r, vga_g, vga_b;
    wire       vga_hs, vga_vs;

    reg [7:0] images     [0:12543];
    reg [7:0] exp_hidden [0:511];
    reg [3:0] exp_digit  [0:15];

    reg [7:0] reply [0:32];
    integer   errors = 0;
    integer   n, j, img, t;

    nexys_top #(
        .DEBOUNCE_CYCLES(20'd4),
        .SEG_REFRESH_MSB(4),
        .CLKS_PER_BIT(CPB)
    ) dut (
        .CLK100MHZ(clk), .CPU_RESETN(rst_n), .BTNC(btnc), .SW(sw),
        .UART_TXD_IN(rx_line), .UART_RXD_OUT(tx_line),
        .LED(led), .SEG(seg), .DP(dp), .AN(an),
        .VGA_R(vga_r), .VGA_G(vga_g), .VGA_B(vga_b), .VGA_HS(vga_hs), .VGA_VS(vga_vs)
    );

    always #5 clk = ~clk;

    // Laptop sends one byte: start bit, 8 data bits LSB first, stop bit
    task send_byte;
        input [7:0] b;
        integer i;
        begin
            rx_line = 1'b0;  repeat (CPB) @(posedge clk);
            for (i = 0; i < 8; i = i + 1) begin
                rx_line = b[i];  repeat (CPB) @(posedge clk);
            end
            rx_line = 1'b1;  repeat (CPB) @(posedge clk);
        end
    endtask

    // Laptop receives one byte (with a timeout so a silent board fails, not hangs)
    task recv_byte;
        output [7:0] b;
        integer i, w;
        begin
            w = 0;
            while (tx_line && w < 200000) begin @(posedge clk); w = w + 1; end
            if (w >= 200000) begin
                $display("FAIL: no reply from the board");
                errors = errors + 1;
                b = 8'hxx;
            end else begin
                repeat (CPB / 2) @(posedge clk);          // middle of start bit
                for (i = 0; i < 8; i = i + 1) begin
                    repeat (CPB) @(posedge clk);
                    b[i] = tx_line;
                end
                repeat (CPB) @(posedge clk);              // stop bit
            end
        end
    endtask

    task send_image;
        input integer k;
        integer p;
        begin
            send_byte(8'hFF);
            for (p = 0; p < 784; p = p + 1)
                send_byte(images[k * 784 + p]);
        end
    endtask

    task check_reply;
        input integer k;
        integer h, bad;
        begin
            bad = 0;
            for (h = 0; h < 33; h = h + 1) recv_byte(reply[h]);
            for (h = 0; h < 32; h = h + 1)
                if (reply[h] !== exp_hidden[k * 32 + h]) bad = bad + 1;
            if (bad != 0) begin
                $display("FAIL image %0d: %0d of 32 hidden values differ from Python", k, bad);
                errors = errors + 1;
            end
            if (reply[32] !== {4'd0, exp_digit[k]}) begin
                $display("FAIL image %0d: digit %0d, Python says %0d", k, reply[32], exp_digit[k]);
                errors = errors + 1;
            end
            if (bad == 0 && reply[32] === {4'd0, exp_digit[k]})
                $display("ok   image %0d sent over UART: 32/32 hidden values match, digit %0d", k, reply[32]);
            if (led[1] !== 1'b0) begin
                $display("FAIL image %0d: LED1 (correct) must stay off for drawn images", k);
                errors = errors + 1;
            end
        end
    endtask

    initial begin
        $readmemh("data/images.hex", images);
        $readmemh("data/exp_hidden.hex", exp_hidden);
        $readmemh("data/exp_digit.hex", exp_digit);

        #25 rst_n = 1'b1;
        repeat (10) @(posedge clk);

        // A broken half frame (as if the cable was pulled), then a full one:
        // the 0xFF start byte must resync and only the full frame may run.
        send_byte(8'hFF);
        for (n = 0; n < 100; n = n + 1) send_byte(8'h7F);
        send_image(3);
        check_reply(3);

        // More drawings back to back, including image 5 (the one the model gets wrong)
        img = 5;  send_image(img);  check_reply(img);
        img = 12; send_image(img);  check_reply(img);

        // Moving a switch returns to stored images: image 7 via BTNC must be correct.
        sw = 4'd7;
        repeat (10) @(posedge clk);
        btnc = 1'b1;  repeat (20) @(posedge clk);  btnc = 1'b0;
        t = 0;
        while (!led[0] && t < 100000) begin @(posedge clk); t = t + 1; end
        if (!led[0] || !led[1]) begin
            $display("FAIL: stored image 7 after leaving draw mode (LED0=%b LED1=%b)", led[0], led[1]);
            errors = errors + 1;
        end else
            $display("ok   back to stored images: image 7 correct (LED0 and LED1 on)");

        if (errors == 0) $display("PASS: tb_uart_draw all checks passed");
        else             $display("FAIL: tb_uart_draw failed with %0d error(s)", errors);
        $finish;
    end

endmodule
