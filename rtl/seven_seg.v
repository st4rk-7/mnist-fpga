`timescale 1ns / 1ps

// seven_seg.v - 8-digit common-anode seven-segment driver for Nexys A7-100T.
// Displays: "<img_num> - t <true_label> - P <pred_digit>"
// In draw mode (image from the laptop) it shows "-- - t - - P <pred_digit>".
// All an[7:0], seg[6:0] (CA..CG), and dp signals are active-low.
module seven_seg #(
    parameter REFRESH_MSB = 19  // ~763 Hz digit-scan rate at 100 MHz
) (
    input  wire       clk,
    input  wire       rst_n,
    input  wire [3:0] img_sel,
    input  wire       draw_mode,  // 1 = drawn image: no number, no true label
    input  wire [3:0] true_label,
    input  wire [3:0] pred_digit,
    input  wire       pred_valid,
    output reg  [7:0] an,
    output reg  [6:0] seg,
    output wire       dp
);

    // Character codes for internal 5-bit symbol mux
    localparam [4:0] SYM_DASH  = 5'd10;
    localparam [4:0] SYM_T     = 5'd11;
    localparam [4:0] SYM_P     = 5'd12;
    localparam [4:0] SYM_BLANK = 5'd15;

    reg [REFRESH_MSB:0] refresh_cnt;

    always @(posedge clk) begin
        if (!rst_n) begin
            refresh_cnt <= {(REFRESH_MSB + 1){1'b0}};
        end else begin
            refresh_cnt <= refresh_cnt + 1'b1;
        end
    end

    wire [2:0] digit_sel;
    assign digit_sel = refresh_cnt[REFRESH_MSB : REFRESH_MSB - 2];

    wire [3:0] img_tens;
    wire [3:0] img_ones;
    assign img_tens = (img_sel >= 4'd10) ? 4'd1 : 4'd0;
    assign img_ones = (img_sel >= 4'd10) ? (img_sel - 4'd10) : img_sel;

    reg [4:0] sym;

    always @(*) begin
        an  = 8'b1111_1111;
        sym = SYM_BLANK;

        case (digit_sel)
            3'd7: begin
                an  = 8'b0111_1111;
                sym = draw_mode ? SYM_DASH : {1'b0, img_tens};
            end
            3'd6: begin
                an  = 8'b1011_1111;
                sym = draw_mode ? SYM_DASH : {1'b0, img_ones};
            end
            3'd5: begin
                an  = 8'b1101_1111;
                sym = SYM_DASH;
            end
            3'd4: begin
                an  = 8'b1110_1111;
                sym = SYM_T;
            end
            3'd3: begin
                an  = 8'b1111_0111;
                sym = draw_mode ? SYM_DASH : {1'b0, true_label};
            end
            3'd2: begin
                an  = 8'b1111_1011;
                sym = SYM_DASH;
            end
            3'd1: begin
                an  = 8'b1111_1101;
                sym = SYM_P;
            end
            3'd0: begin
                an  = 8'b1111_1110;
                sym = pred_valid ? {1'b0, pred_digit} : SYM_DASH;
            end
            default: begin
                an  = 8'b1111_1111;
                sym = SYM_BLANK;
            end
        endcase
    end

    // Active-low segment LUT: {CG, CF, CE, CD, CC, CB, CA}
    always @(*) begin
        case (sym)
            5'd0:     seg = 7'b100_0000;
            5'd1:     seg = 7'b111_1001;
            5'd2:     seg = 7'b010_0100;
            5'd3:     seg = 7'b011_0000;
            5'd4:     seg = 7'b001_1001;
            5'd5:     seg = 7'b001_0010;
            5'd6:     seg = 7'b000_0010;
            5'd7:     seg = 7'b111_1000;
            5'd8:     seg = 7'b000_0000;
            5'd9:     seg = 7'b001_0000;
            SYM_DASH: seg = 7'b011_1111;
            SYM_T:    seg = 7'b000_0111;
            SYM_P:    seg = 7'b000_1100;
            default:  seg = 7'b111_1111;
        endcase
    end

    assign dp = 1'b1;  // decimal point off

endmodule
