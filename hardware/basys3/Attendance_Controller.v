// ============================================================================
// File: Attendance_Controller.v
// Project: AttendEdge Smart Attendance Management System
// Target Board: Digilent Basys 3 (Xilinx Artix-7 XC7A35T-1CPG236C)
// Module: 9-State Verilog FSM Attendance Controller & 64-Bit Flip-Flop Register
// ============================================================================

`timescale 1ns / 1ps

module Attendance_Controller (
    input  wire        clk,              // 100 MHz Master System Clock
    input  wire        reset,            // Active-high synchronous reset
    input  wire        scan_valid,       // Optical reader capture strobe (from UART / ESP32-CAM)
    input  wire [5:0]  capture_id,       // Student index (0..62)
    input  wire [4:0]  current_hour,     // 24-hr format hour (0..23)
    input  wire [5:0]  current_minute,   // Minute (0..59)
    input  wire [5:0]  current_second,   // Second (0..59)
    output reg  [2:0]  status_code,      // Hardware status reply (0=None, 1=Already, 2=Bad ID, 3=Out Window, 4=Recorded)
    output reg         status_valid,     // High for 1 cycle when status_code is valid
    output reg  [63:0] attendance_bits,  // 64-bit register file (Bit 0..62 for students 25EV001..25EV063)
    output reg  [3:0]  current_state_dbg // State debug for onboard LEDs
);

    // ------------------------------------------------------------------------
    // FSM State Encoding (9-State One-Hot / Binary Architecture)
    // ------------------------------------------------------------------------
    localparam S_IDLE            = 4'd1;
    localparam S_RECEIVE         = 4'd2;
    localparam S_CHECK_TIME      = 4'd3;
    localparam S_VERIFY          = 4'd4;
    localparam S_CHECK_DUP       = 4'd5;
    localparam S_RECORD          = 4'd6;
    localparam S_INVALID         = 4'd7;
    localparam S_ALREADY_PRESENT = 4'd8;
    localparam S_REPORT          = 4'd9;

    // Status Code Definitions
    localparam CODE_IDLE         = 3'd0;
    localparam CODE_ALREADY      = 3'd1; // Student was previously recorded today
    localparam CODE_BAD_ID       = 3'd2; // Index exceeds valid roster range (0..62)
    localparam CODE_OUT_WINDOW   = 3'd3; // Outside 08:00 - 08:35 window
    localparam CODE_RECORDED     = 3'd4; // Bit updated 0 -> 1

    // Internal Registers
    reg [3:0] state, next_state;
    reg [5:0] id_reg;
    reg [4:0] hour_reg;
    reg [5:0] min_reg;
    reg [2:0] result_code;

    // Time window comparator: 08:00 to 08:35
    wire in_time_window;
    assign in_time_window = (hour_reg == 5'd8) && (min_reg <= 6'd35);

    // ID Range comparator: 0 to 62 (valid 63 students)
    wire valid_id_range;
    assign valid_id_range = (id_reg < 6'd63);

    // State Transition Logic
    always @(posedge clk) begin
        if (reset) begin
            state             <= S_IDLE;
            id_reg            <= 6'd0;
            hour_reg          <= 5'd0;
            min_reg           <= 6'd0;
            attendance_bits   <= 64'd0;
            status_code       <= CODE_IDLE;
            status_valid      <= 1'b0;
            result_code       <= CODE_IDLE;
            current_state_dbg <= S_IDLE;
        end else begin
            state             <= next_state;
            current_state_dbg <= next_state;
            status_valid      <= 1'b0; // Default pulse low

            case (state)
                S_IDLE: begin
                    if (scan_valid) begin
                        id_reg   <= capture_id;
                        hour_reg <= current_hour;
                        min_reg  <= current_minute;
                    end
                end

                S_CHECK_TIME: begin
                    if (!in_time_window) begin
                        result_code <= CODE_OUT_WINDOW;
                    end
                end

                S_VERIFY: begin
                    if (!valid_id_range) begin
                        result_code <= CODE_BAD_ID;
                    end
                end

                S_ALREADY_PRESENT: begin
                    result_code <= CODE_ALREADY;
                end

                S_RECORD: begin
                    // Flip-Flop Register Bit Update: 0 -> 1
                    attendance_bits[id_reg] <= 1'b1;
                    result_code             <= CODE_RECORDED;
                end

                S_REPORT: begin
                    status_code  <= result_code;
                    status_valid <= 1'b1;
                end

                default: ;
            endcase
        end
    end

    // Next State Combinational Logic
    always @(*) begin
        next_state = state;
        case (state)
            S_IDLE: begin
                if (scan_valid)
                    next_state = S_RECEIVE;
                else
                    next_state = S_IDLE;
            end

            S_RECEIVE: begin
                next_state = S_CHECK_TIME;
            end

            S_CHECK_TIME: begin
                if (in_time_window)
                    next_state = S_VERIFY;
                else
                    next_state = S_INVALID;
            end

            S_VERIFY: begin
                if (valid_id_range)
                    next_state = S_CHECK_DUP;
                else
                    next_state = S_INVALID;
            end

            S_CHECK_DUP: begin
                if (attendance_bits[id_reg] == 1'b1)
                    next_state = S_ALREADY_PRESENT;
                else
                    next_state = S_RECORD;
            end

            S_RECORD: begin
                next_state = S_REPORT;
            end

            S_INVALID: begin
                next_state = S_REPORT;
            end

            S_ALREADY_PRESENT: begin
                next_state = S_REPORT;
            end

            S_REPORT: begin
                next_state = S_IDLE;
            end

            default: next_state = S_IDLE;
        endcase
    end

endmodule
