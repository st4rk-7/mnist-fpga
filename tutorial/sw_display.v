`timescale 1ns / 1ps

// sw_display.v - Show the 4-bit switch value as one hex digit (0..F)
// on the rightmost 7-segment display, and copy the switches to the LEDs.
module sw_display (
    input  wire [3:0] SW,     // slide switches SW3..SW0
    output wire [3:0] LED,    // LEDs LD3..LD0
    output reg  [6:0] SEG,    // segments {CG,CF,CE,CD,CC,CB,CA}, active-low
    output wire       DP,     // decimal point, active-low
    output wire [7:0] AN      // digit enables, active-low
);

    assign LED = SW;              // each LED follows its switch
    assign AN  = 8'b1111_1110;    // turn on only the rightmost digit (AN0)
    assign DP  = 1'b1;            // decimal point off

    // Hex-to-7-segment decoder. A 0 lights a segment (active-low).
    always @(*) begin
        case (SW)
            4'h0: SEG = 7'b1000000;
            4'h1: SEG = 7'b1111001;
            4'h2: SEG = 7'b0100100;
            4'h3: SEG = 7'b0110000;
            4'h4: SEG = 7'b0011001;
            4'h5: SEG = 7'b0010010;
            4'h6: SEG = 7'b0000010;
            4'h7: SEG = 7'b1111000;
            4'h8: SEG = 7'b0000000;
            4'h9: SEG = 7'b0010000;
            4'hA: SEG = 7'b0001000;
            4'hB: SEG = 7'b0000011;
            4'hC: SEG = 7'b1000110;
            4'hD: SEG = 7'b0100001;
            4'hE: SEG = 7'b0000110;
            default: SEG = 7'b0001110;   // 4'hF
        endcase
    end

endmodule
