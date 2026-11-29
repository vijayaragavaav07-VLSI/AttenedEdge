// ============================================================================
// File: attendedge_Top.v
// Module: Top-Level Integration on Digilent Basys 3 FPGA
// Interfaces:
//   - USB-UART (FTDI bridge on Basys 3: RsRx, RsTx)
//   - ESP32-CAM UART connection on PMOD Header JA
//   - 16 LEDs: led[2:0]=status_code, led[6:3]=fsm_state, led[15:8]=attendance_bits[7:0]
//   - 4-Digit 7-Segment Display showing current Present Student Count (0..63)
// ============================================================================
`timescale 1ns / 1ps

module attendedge_Top (
    input  wire        clk,        // 100 MHz oscillator (pin W5)
    input  wire        btnC,       // Reset button (pin U18)
    input  wire        RsRx,       // USB UART RX (pin B18)
    output wire        RsTx,       // USB UART TX (pin A18)
    input  wire        ja_rx,      // ESP32-CAM optical reader UART RX (pin J1)
    output wire        ja_tx,      // ESP32-CAM optical reader UART TX (pin J2)
    output wire [15:0] led,        // 16 onboard status LEDs
    output wire [6:0]  seg,        // 7-segment cathodes (CA..CG)
    output wire [3:0]  an          // 7-segment anodes (AN0..AN3)
);

    // Synchronize and debounce reset
    reg reset_sync1, reset_sync2;
    always @(posedge clk) begin
        reset_sync1 <= btnC;
        reset_sync2 <= reset_sync1;
    end
    wire rst = reset_sync2;

    // UART RX from PC USB or ESP32-CAM
    wire uart_rx_in = RsRx & ja_rx; // Active low idle is 1, so AND allows either line
    wire rx_done;
    wire [7:0] rx_byte;

    uart_rx #(.CLKS_PER_BIT(868)) u_rx (
        .clk(clk),
        .rx_serial(uart_rx_in),
        .rx_done(rx_done),
        .rx_byte(rx_byte)
    );

    // Real-Time Clock Simulator (08:15 default start if no RTC input)
    reg [26:0] one_sec_counter = 0;
    reg [4:0]  hw_hour   = 5'd8;
    reg [5:0]  hw_minute = 6'd15;
    reg [5:0]  hw_second = 6'd0;

    always @(posedge clk) begin
        if (rst) begin
            one_sec_counter <= 0;
            hw_hour   <= 5'd8;
            hw_minute <= 6'd15;
            hw_second <= 6'd0;
        end else begin
            if (one_sec_counter == 27'd99_999_999) begin
                one_sec_counter <= 0;
                if (hw_second == 6'd59) begin
                    hw_second <= 0;
                    if (hw_minute == 6'd59) begin
                        hw_minute <= 0;
                        if (hw_hour == 5'd23)
                            hw_hour <= 0;
                        else
                            hw_hour <= hw_hour + 1;
                    end else
                        hw_minute <= hw_minute + 1;
                end else
                    hw_second <= hw_second + 1;
            end else
                one_sec_counter <= one_sec_counter + 1;
        end
    end

    // 9-State FSM Controller Instance
    wire [2:0]  status_code;
    wire        status_valid;
    wire [63:0] attendance_bits;
    wire [3:0]  current_state_dbg;

    Attendance_Controller u_fsm (
        .clk(clk),
        .reset(rst),
        .scan_valid(rx_done),
        .capture_id(rx_byte[5:0]),
        .current_hour(hw_hour),
        .current_minute(hw_minute),
        .current_second(hw_second),
        .status_code(status_code),
        .status_valid(status_valid),
        .attendance_bits(attendance_bits),
        .current_state_dbg(current_state_dbg)
    );

    // UART TX Reply to PC and ESP32-CAM
    wire [7:0] tx_payload = {5'b00000, status_code};
    wire tx_active, tx_serial, tx_done;

    uart_tx #(.CLKS_PER_BIT(868)) u_tx (
        .clk(clk),
        .tx_start(status_valid),
        .tx_byte(tx_payload),
        .tx_active(tx_active),
        .tx_serial(tx_serial),
        .tx_done(tx_done)
    );

    assign RsTx  = tx_serial;
    assign ja_tx = tx_serial;

    // LED Assignment
    assign led[2:0]   = status_code;             // 3-bit Hardware Status (1=Already, 2=Bad ID, 3=Out Window, 4=Recorded)
    assign led[6:3]   = current_state_dbg;       // 4-bit FSM State
    assign led[7]     = tx_active;               // UART TX Activity
    assign led[15:8]  = attendance_bits[7:0];    // Low 8 student attendance bits (25EV001..25EV008)

    // Calculate Total Present Count (Sum of 63 bits)
    integer i;
    reg [6:0] present_count;
    always @(*) begin
        present_count = 0;
        for (i = 0; i < 63; i = i + 1) begin
            present_count = present_count + attendance_bits[i];
        end
    end

    // Display Present Count on 7-Segment Display
    reg [19:0] refresh_counter = 0;
    always @(posedge clk) refresh_counter <= refresh_counter + 1;
    wire [1:0] active_digit = refresh_counter[19:18];

    reg [3:0] digit_val;
    reg [3:0] an_reg;
    always @(*) begin
        case (active_digit)
            2'b00: begin
                an_reg    = 4'b1110; // Digit 0: Present Ones
                digit_val = present_count % 10;
            end
            2'b01: begin
                an_reg    = 4'b1101; // Digit 1: Present Tens
                digit_val = (present_count / 10) % 10;
            end
            2'b10: begin
                an_reg    = 4'b1011; // Digit 2: Total 63 Tens
                digit_val = 4'd6;
            end
            2'b11: begin
                an_reg    = 4'b0111; // Digit 3: Total 63 Ones
                digit_val = 4'd3;
            end
        endcase
    end
    assign an = an_reg;

    // 7-Segment Decoder (Cathode active-low: CA..CG)
    reg [6:0] seg_reg;
    always @(*) begin
        case (digit_val)
            4'd0: seg_reg = 7'b1000000;
            4'd1: seg_reg = 7'b1111001;
            4'd2: seg_reg = 7'b0100100;
            4'd3: seg_reg = 7'b0110000;
            4'd4: seg_reg = 7'b0011001;
            4'd5: seg_reg = 7'b0010010;
            4'd6: seg_reg = 7'b0000010;
            4'd7: seg_reg = 7'b1111000;
            4'd8: seg_reg = 7'b0000000;
            4'd9: seg_reg = 7'b0010000;
            default: seg_reg = 7'b1111111;
        endcase
    end
    assign seg = seg_reg;

endmodule
