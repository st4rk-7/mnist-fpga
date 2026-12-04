`timescale 1ns / 1ps

module tb_seven_seg;

    reg        clk;
    reg        rst_n;
    reg  [3:0] img_sel;
    reg  [3:0] true_label;
    reg  [3:0] pred_digit;
    reg        pred_valid;
    wire [7:0] an;
    wire [6:0] seg;
    wire       dp;

    integer errors = 0;
    reg [7:0] seen_an;
    integer cyc;

    seven_seg #(
        .REFRESH_MSB(2)
    ) dut (
        .clk        (clk),
        .rst_n      (rst_n),
        .img_sel    (img_sel),
        .draw_mode  (1'b0),
        .true_label (true_label),
        .pred_digit (pred_digit),
        .pred_valid (pred_valid),
        .an         (an),
        .seg        (seg),
        .dp         (dp)
    );

    always #5 clk = ~clk;

    initial begin
        clk        = 1'b0;
        rst_n      = 1'b0;
        img_sel    = 4'd14;
        true_label = 4'd9;
        pred_digit = 4'd9;
        pred_valid = 1'b0;
        seen_an    = 8'd0;

        #20 rst_n = 1'b1;

        // Check all 8 anodes get scanned and AN[0] shows dash '-' before pred_valid
        for (cyc = 0; cyc < 8; cyc = cyc + 1) begin
            @(posedge clk);
            #1;
            if (dp !== 1'b1) begin
                $display("FAIL: dp should be 1 (off), got %b", dp);
                errors = errors + 1;
            end
            case (an)
                8'b0111_1111: begin seen_an[7] = 1'b1; if (seg !== 7'b111_1001) errors = errors + 1; end // '1'
                8'b1011_1111: begin seen_an[6] = 1'b1; if (seg !== 7'b001_1001) errors = errors + 1; end // '4'
                8'b1101_1111: begin seen_an[5] = 1'b1; if (seg !== 7'b011_1111) errors = errors + 1; end // '-'
                8'b1110_1111: begin seen_an[4] = 1'b1; if (seg !== 7'b000_0111) errors = errors + 1; end // 't'
                8'b1111_0111: begin seen_an[3] = 1'b1; if (seg !== 7'b001_0000) errors = errors + 1; end // '9'
                8'b1111_1011: begin seen_an[2] = 1'b1; if (seg !== 7'b011_1111) errors = errors + 1; end // '-'
                8'b1111_1101: begin seen_an[1] = 1'b1; if (seg !== 7'b000_1100) errors = errors + 1; end // 'P'
                8'b1111_1110: begin seen_an[0] = 1'b1; if (seg !== 7'b011_1111) errors = errors + 1; end // '-'
                default: errors = errors + 1;
            endcase
        end

        if (seen_an !== 8'hFF) begin
            $display("FAIL: not all 8 anodes scanned, seen_an=%b", seen_an);
            errors = errors + 1;
        end

        // Now assert pred_valid and verify AN[0] displays '9'
        pred_valid = 1'b1;
        cyc = 0;
        while (an !== 8'b1111_1110 && cyc < 16) begin
            @(posedge clk);
            cyc = cyc + 1;
        end
        #1;
        if (an !== 8'b1111_1110 || seg !== 7'b001_0000) begin
            $display("FAIL: expected AN[0] = '9' (0010000), got an=%b seg=%b", an, seg);
            errors = errors + 1;
        end

        if (errors == 0)
            $display("PASS: tb_seven_seg all checks passed");
        else
            $display("FAIL: tb_seven_seg failed with %0d error(s)", errors);

        $finish;
    end

endmodule
