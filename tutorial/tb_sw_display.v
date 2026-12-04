`timescale 1ns / 1ps

// Self-checking testbench: tries all 16 switch values.
// Expected segments use the common active-HIGH table {g,f,e,d,c,b,a},
// so the check is independent of how sw_display.v writes its table.
module tb_sw_display;

    reg  [3:0] SW;
    wire [3:0] LED;
    wire [6:0] SEG;
    wire       DP;
    wire [7:0] AN;

    reg  [6:0] lit [0:15];
    integer i, errors = 0;

    sw_display dut (.SW(SW), .LED(LED), .SEG(SEG), .DP(DP), .AN(AN));

    initial begin
        lit[0]  = 7'h3F; lit[1]  = 7'h06; lit[2]  = 7'h5B; lit[3]  = 7'h4F;
        lit[4]  = 7'h66; lit[5]  = 7'h6D; lit[6]  = 7'h7D; lit[7]  = 7'h07;
        lit[8]  = 7'h7F; lit[9]  = 7'h6F; lit[10] = 7'h77; lit[11] = 7'h7C;
        lit[12] = 7'h39; lit[13] = 7'h5E; lit[14] = 7'h79; lit[15] = 7'h71;

        for (i = 0; i < 16; i = i + 1) begin
            SW = i[3:0];
            #10;
            if (SEG !== ~lit[i] || LED !== SW || AN !== 8'hFE || DP !== 1'b1) begin
                $display("FAIL SW=%h SEG=%b expected %b", SW, SEG, ~lit[i]);
                errors = errors + 1;
            end else
                $display("ok   SW=%b -> shows %h  (SEG=%b)", SW, SW, SEG);
        end

        if (errors == 0) $display("tb_sw_display: PASS (16/16)");
        else             $display("tb_sw_display: FAIL (%0d errors)", errors);
        $finish;
    end

endmodule
