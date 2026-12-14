`timescale 1ns / 1ps

// tb_btn_counter.v - self-checking testbench for btn_counter.v
//
// The real button bounces: it changes 0/1 several times for a few ms before it
// settles. Here DEBOUNCE_CYCLES = 4, so a bounce of 2 clocks is "short" and a
// hold of 20 clocks is "stable" (on the board: 10 ms).
//
// Checks:
//   1. after reset: count = 0, display shows 0
//   2. SW0 = 1 (debounce on): 3 bouncy presses -> count goes 1, 2, 3 (exactly +1 each)
//   3. SW0 = 0 (raw):         1 bouncy press  -> count jumps by more than 1
//   4. CPU_RESETN             -> count back to 0
//   5. every step: LED = count, SEG = 7-segment pattern of count, AN = 11111110, DP = 1
//
// Run (from the repository root):
//   iverilog -g2005 -Wall -o build/tb_btn tutorial/counter/tb_btn_counter.v \
//       tutorial/counter/btn_counter.v rtl/debounce.v && vvp build/tb_btn
module tb_btn_counter;

    reg        clk = 1'b0;
    reg        rst_n = 1'b0;
    reg        btn = 1'b0;
    reg        sw0 = 1'b1;
    wire [3:0] LED;
    wire [6:0] SEG;
    wire       DP;
    wire [7:0] AN;

    reg  [6:0] lit [0:15];          // standard active-HIGH table {g,f,e,d,c,b,a}
    integer    errors = 0;
    reg  [3:0] before;

    btn_counter #(.DEBOUNCE_CYCLES(20'd4)) dut (
        .CLK100MHZ(clk), .CPU_RESETN(rst_n), .BTNC(btn), .SW0(sw0),
        .LED(LED), .SEG(SEG), .DP(DP), .AN(AN)
    );

    always #5 clk = ~clk;           // 100 MHz

    // one bouncy press: bounce on the way down and on the way up
    task press;
        begin
            btn = 1; #20; btn = 0; #20; btn = 1; #20; btn = 0; #20;   // bounce (2 clocks each)
            btn = 1; #200;                                              // held down (20 clocks)
            btn = 0; #20; btn = 1; #20;                                 // release bounce
            btn = 0; #200;                                              // released (20 clocks)
        end
    endtask

    task check_display(input [3:0] expect, input [8*24-1:0] what);
        begin
            if (dut.count !== expect || LED !== expect || SEG !== ~lit[expect] ||
                AN !== 8'b1111_1110 || DP !== 1'b1) begin
                $display("FAIL %0s: count=%0d LED=%b SEG=%b AN=%b DP=%b (expected count %0d, SEG %b)",
                         what, dut.count, LED, SEG, AN, DP, expect, ~lit[expect]);
                errors = errors + 1;
            end else
                $display("ok   %0s: count=%h  LED=%b  SEG=%b", what, dut.count, LED, SEG);
        end
    endtask

    initial begin
        lit[0]  = 7'h3F; lit[1]  = 7'h06; lit[2]  = 7'h5B; lit[3]  = 7'h4F;
        lit[4]  = 7'h66; lit[5]  = 7'h6D; lit[6]  = 7'h7D; lit[7]  = 7'h07;
        lit[8]  = 7'h7F; lit[9]  = 7'h6F; lit[10] = 7'h77; lit[11] = 7'h7C;
        lit[12] = 7'h39; lit[13] = 7'h5E; lit[14] = 7'h79; lit[15] = 7'h71;

        #43 rst_n = 1'b1;  #50;                           // release reset away from a clock edge
        check_display(4'd0, "after reset");

        sw0 = 1'b1;                                       // debounce ON
        press; check_display(4'd1, "debounced press 1");
        press; check_display(4'd2, "debounced press 2");
        press; check_display(4'd3, "debounced press 3");

        sw0 = 1'b0;                                       // debounce OFF (raw)
        before = dut.count;
        press;
        if (dut.count - before > 4'd1)
            $display("ok   raw press: count jumped %0d -> %0d (bounce counted %0d times)",
                     before, dut.count, dut.count - before);
        else begin
            $display("FAIL raw press: count %0d -> %0d, expected a jump of more than 1", before, dut.count);
            errors = errors + 1;
        end
        check_display(dut.count, "raw press display");

        rst_n = 1'b0; #40; rst_n = 1'b1; #40;             // CPU_RESETN
        check_display(4'd0, "after CPU_RESETN");

        if (errors == 0) $display("tb_btn_counter: PASS");
        else             $display("tb_btn_counter: FAIL (%0d errors)", errors);
        $finish;
    end

endmodule
