import type { Express } from "express";
import { createServer, type Server } from "http";
import { storage } from "./storage";
import { insertTestSessionSchema, insertReadingSchema, insertSessionImageSchema } from "@shared/schema";
import { execSync } from "child_process";
import path from "path";
import fs from "fs";
import crypto from "crypto";
import { setupWebSocket, broadcastToSession, authorizeSession, revokeSession } from "./websocket";
import { ai } from "./replit_integrations/image/client";

function calculateSuperheat(lowPressure: number, suctionLineTemp: number, refrigerant: string): number | null {
  const satTemp = getSatTemp(lowPressure, refrigerant);
  if (satTemp === null) return null;
  return Math.round((suctionLineTemp - satTemp) * 10) / 10;
}

function calculateSubcooling(highPressure: number, liquidLineTemp: number, refrigerant: string): number | null {
  const satTemp = getSatTemp(highPressure, refrigerant);
  if (satTemp === null) return null;
  return Math.round((satTemp - liquidLineTemp) * 10) / 10;
}

function getSatTemp(pressure: number, refrigerant: string): number | null {
  const tables: Record<string, { p: number; t: number }[]> = {
    "R-134a": [
      { p: 1.6, t: -48 }, { p: 3.3, t: -40 }, { p: 5.6, t: -36 }, { p: 8.2, t: -32 },
      { p: 11, t: -28 }, { p: 14.1, t: -24 }, { p: 17.5, t: -20 }, { p: 21.2, t: -16 },
      { p: 25.2, t: -12 }, { p: 29.5, t: -8 }, { p: 34.2, t: -4 }, { p: 39.3, t: 0 },
      { p: 44.8, t: 2 }, { p: 50.7, t: 4 }, { p: 57, t: 6 }, { p: 63.7, t: 8 },
      { p: 71, t: 10 }, { p: 78.7, t: 12 }, { p: 87, t: 14 }, { p: 95.8, t: 16 },
      { p: 105.1, t: 18 }, { p: 115.1, t: 20 }, { p: 125.6, t: 22 }, { p: 136.8, t: 24 },
      { p: 148.7, t: 26 }, { p: 161.2, t: 28 }, { p: 174.4, t: 30 }, { p: 188.4, t: 32 },
      { p: 203.1, t: 34 }, { p: 218.7, t: 36 }, { p: 235, t: 38 }, { p: 252.1, t: 40 },
      { p: 270.2, t: 42 }, { p: 289.1, t: 44 }, { p: 308.9, t: 46 }, { p: 329.7, t: 48 },
      { p: 351.5, t: 50 }, { p: 374.3, t: 52 }, { p: 398.1, t: 56 }, { p: 423, t: 60 },
    ],
    "R-410A": [
      { p: 6, t: -48 }, { p: 8.3, t: -44 }, { p: 10.8, t: -40 }, { p: 13.4, t: -36 },
      { p: 16.3, t: -32 }, { p: 19.4, t: -28 }, { p: 22.7, t: -24 }, { p: 26.3, t: -20 },
      { p: 30.2, t: -16 }, { p: 34.3, t: -12 }, { p: 38.7, t: -8 }, { p: 43.4, t: -4 },
      { p: 48.4, t: 0 }, { p: 51.1, t: 2 }, { p: 53.8, t: 4 }, { p: 56.6, t: 6 },
      { p: 59.5, t: 8 }, { p: 62.4, t: 10 }, { p: 65.5, t: 12 }, { p: 68.6, t: 14 },
      { p: 71.9, t: 16 }, { p: 75.2, t: 18 }, { p: 78.7, t: 20 }, { p: 82.2, t: 22 },
      { p: 85.8, t: 24 }, { p: 89.6, t: 26 }, { p: 93.4, t: 28 }, { p: 97.4, t: 30 },
      { p: 101.4, t: 32 }, { p: 105.6, t: 34 }, { p: 109.9, t: 36 }, { p: 114.3, t: 38 },
      { p: 118.8, t: 40 }, { p: 123.4, t: 42 }, { p: 128.2, t: 44 }, { p: 133, t: 46 },
      { p: 138, t: 48 }, { p: 143.2, t: 50 }, { p: 148.4, t: 52 }, { p: 159.3, t: 56 },
      { p: 170.7, t: 60 }, { p: 182.7, t: 64 }, { p: 195.3, t: 68 }, { p: 208.4, t: 72 },
      { p: 222.2, t: 76 }, { p: 236.5, t: 80 }, { p: 251.6, t: 84 }, { p: 267.3, t: 88 },
      { p: 283.6, t: 92 }, { p: 300.7, t: 96 }, { p: 318.7, t: 100 }, { p: 337.1, t: 104 },
      { p: 356.5, t: 108 }, { p: 376.6, t: 112 }, { p: 397.6, t: 116 }, { p: 419.4, t: 120 },
      { p: 442.1, t: 124 }, { p: 465.8, t: 128 }, { p: 490.3, t: 132 }, { p: 515.9, t: 136 },
      { p: 542.5, t: 140 }, { p: 570.2, t: 144 }, { p: 599, t: 148 },
    ],
    "R-32": [
      { p: 6.2, t: -48 }, { p: 8.5, t: -44 }, { p: 11, t: -40 }, { p: 13.7, t: -36 },
      { p: 16.6, t: -32 }, { p: 19.8, t: -28 }, { p: 23.2, t: -24 }, { p: 26.8, t: -20 },
      { p: 30.7, t: -16 }, { p: 34.9, t: -12 }, { p: 39.4, t: -8 }, { p: 44.1, t: -4 },
      { p: 49.2, t: 0 }, { p: 51.9, t: 2 }, { p: 54.7, t: 4 }, { p: 57.5, t: 6 },
      { p: 60.5, t: 8 }, { p: 63.5, t: 10 }, { p: 66.6, t: 12 }, { p: 69.8, t: 14 },
      { p: 73.1, t: 16 }, { p: 76.5, t: 18 }, { p: 80, t: 20 }, { p: 83.6, t: 22 },
      { p: 87.3, t: 24 }, { p: 91.1, t: 26 }, { p: 95.1, t: 28 }, { p: 99.1, t: 30 },
      { p: 103.2, t: 32 }, { p: 107.5, t: 34 }, { p: 111.9, t: 36 }, { p: 116.3, t: 38 },
      { p: 120.9, t: 40 }, { p: 125.7, t: 42 }, { p: 130.5, t: 44 }, { p: 135.5, t: 46 },
      { p: 140.6, t: 48 }, { p: 145.8, t: 50 }, { p: 151.2, t: 52 }, { p: 162.3, t: 56 },
      { p: 174, t: 60 }, { p: 186.3, t: 64 }, { p: 199.2, t: 68 }, { p: 212.6, t: 72 },
      { p: 226.7, t: 76 }, { p: 241.5, t: 80 }, { p: 256.9, t: 84 }, { p: 273, t: 88 },
      { p: 289.8, t: 92 }, { p: 307.4, t: 96 }, { p: 325.7, t: 100 }, { p: 344.7, t: 104 },
      { p: 364.6, t: 108 }, { p: 385.3, t: 112 }, { p: 406.9, t: 116 }, { p: 429.3, t: 120 },
      { p: 452.7, t: 124 }, { p: 464.7, t: 128 }, { p: 502.2, t: 132 }, { p: 528.5, t: 136 },
      { p: 555.8, t: 140 }, { p: 584.1, t: 144 }, { p: 613.6, t: 148 },
    ],
    "R-22": [
      { p: 4.8, t: -48 }, { p: 5.9, t: -28 }, { p: 8, t: -24 }, { p: 10.2, t: -20 },
      { p: 12.6, t: -16 }, { p: 15.2, t: -12 }, { p: 17.9, t: -8 }, { p: 20.9, t: -4 },
      { p: 24, t: 0 }, { p: 25.7, t: 2 }, { p: 27.4, t: 4 }, { p: 29.2, t: 6 },
      { p: 31, t: 8 }, { p: 32.8, t: 10 }, { p: 34.8, t: 12 }, { p: 36.8, t: 14 },
      { p: 38.8, t: 16 }, { p: 40.9, t: 18 }, { p: 43.1, t: 20 }, { p: 45.3, t: 22 },
      { p: 47.6, t: 24 }, { p: 50, t: 26 }, { p: 52.4, t: 28 }, { p: 55, t: 30 },
      { p: 57.5, t: 32 }, { p: 60.2, t: 34 }, { p: 62.9, t: 36 }, { p: 65.7, t: 38 },
      { p: 68.6, t: 40 }, { p: 71.5, t: 42 }, { p: 74.5, t: 44 }, { p: 77.6, t: 46 },
      { p: 80.8, t: 48 }, { p: 84.1, t: 50 }, { p: 87.4, t: 52 }, { p: 94.4, t: 56 },
      { p: 101.6, t: 60 }, { p: 109.3, t: 64 }, { p: 117.3, t: 68 }, { p: 125.7, t: 72 },
      { p: 134.5, t: 76 }, { p: 143.6, t: 80 }, { p: 153.2, t: 84 }, { p: 163.2, t: 88 },
      { p: 173.7, t: 92 }, { p: 184.6, t: 96 }, { p: 195.9, t: 100 }, { p: 207.7, t: 104 },
      { p: 220, t: 108 }, { p: 232.8, t: 112 }, { p: 246.1, t: 116 }, { p: 260, t: 120 },
      { p: 274.3, t: 124 }, { p: 289.2, t: 128 }, { p: 304.7, t: 132 }, { p: 320.7, t: 136 },
      { p: 337.4, t: 140 }, { p: 354.6, t: 144 }, { p: 372.5, t: 148 },
    ],
    "R-407C": [
      { p: 9.8, t: -48 }, { p: 11.1, t: -12 }, { p: 13.7, t: -8 }, { p: 16.4, t: -4 },
      { p: 19.4, t: 0 }, { p: 21, t: 2 }, { p: 22.6, t: 4 }, { p: 24.3, t: 6 },
      { p: 26.1, t: 8 }, { p: 27.9, t: 10 }, { p: 29.8, t: 12 }, { p: 31.7, t: 14 },
      { p: 33.7, t: 16 }, { p: 35.7, t: 18 }, { p: 37.9, t: 20 }, { p: 40.1, t: 22 },
      { p: 42.3, t: 24 }, { p: 44.7, t: 26 }, { p: 47.1, t: 28 }, { p: 49.6, t: 30 },
      { p: 52.1, t: 32 }, { p: 54.8, t: 34 }, { p: 57.5, t: 36 }, { p: 60.3, t: 38 },
      { p: 63.2, t: 40 }, { p: 66.1, t: 42 }, { p: 69.2, t: 44 }, { p: 72.3, t: 46 },
      { p: 75.5, t: 48 }, { p: 78.8, t: 50 }, { p: 101.7, t: 52 }, { p: 109.6, t: 56 },
      { p: 118, t: 60 }, { p: 126.7, t: 64 }, { p: 135.8, t: 68 }, { p: 145.4, t: 72 },
      { p: 155.4, t: 76 }, { p: 165.8, t: 80 }, { p: 176.8, t: 84 }, { p: 188.2, t: 88 },
      { p: 200.1, t: 92 }, { p: 212.5, t: 96 }, { p: 225.5, t: 100 }, { p: 239, t: 104 },
      { p: 253, t: 108 }, { p: 267.6, t: 112 }, { p: 282.8, t: 116 }, { p: 298.6, t: 120 },
      { p: 315, t: 124 }, { p: 332, t: 128 }, { p: 349.7, t: 132 }, { p: 368, t: 136 },
      { p: 387, t: 140 }, { p: 406.6, t: 144 }, { p: 427, t: 148 },
    ],
    "R-427A": [
      { p: 10.2, t: -48 }, { p: 10.5, t: -12 }, { p: 13, t: -8 }, { p: 15.7, t: -4 },
      { p: 18.7, t: 0 }, { p: 20.2, t: 2 }, { p: 21.8, t: 4 }, { p: 23.4, t: 6 },
      { p: 25.1, t: 8 }, { p: 26.9, t: 10 }, { p: 28.7, t: 12 }, { p: 30.6, t: 14 },
      { p: 32.5, t: 16 }, { p: 34.5, t: 18 }, { p: 36.6, t: 20 }, { p: 38.7, t: 22 },
      { p: 40.9, t: 24 }, { p: 43.2, t: 26 }, { p: 45.6, t: 28 }, { p: 48, t: 30 },
      { p: 50.5, t: 32 }, { p: 53, t: 34 }, { p: 55.7, t: 36 }, { p: 58.4, t: 38 },
      { p: 61.2, t: 40 }, { p: 64.1, t: 42 }, { p: 67, t: 44 }, { p: 70.1, t: 46 },
      { p: 73.2, t: 48 }, { p: 76.4, t: 50 }, { p: 97.2, t: 52 }, { p: 104.8, t: 56 },
      { p: 112.8, t: 60 }, { p: 121.1, t: 64 }, { p: 129.9, t: 68 }, { p: 139, t: 72 },
      { p: 148.6, t: 76 }, { p: 158.6, t: 80 }, { p: 169.1, t: 84 }, { p: 180.1, t: 88 },
      { p: 191.5, t: 92 }, { p: 203.4, t: 96 }, { p: 215.8, t: 100 }, { p: 228.7, t: 104 },
      { p: 242.1, t: 108 }, { p: 256.1, t: 112 }, { p: 270.7, t: 116 }, { p: 285.8, t: 120 },
      { p: 301.5, t: 124 }, { p: 317.8, t: 128 }, { p: 334.7, t: 132 }, { p: 352.3, t: 136 },
      { p: 370.5, t: 140 }, { p: 389.3, t: 144 }, { p: 408.9, t: 148 },
    ],
    "R-438A": [
      { p: 10.2, t: -48 }, { p: 10.4, t: -12 }, { p: 12.9, t: -8 }, { p: 15.6, t: -4 },
      { p: 18.5, t: 0 }, { p: 20, t: 2 }, { p: 21.6, t: 4 }, { p: 23.2, t: 6 },
      { p: 24.9, t: 8 }, { p: 26.6, t: 10 }, { p: 28.4, t: 12 }, { p: 30.3, t: 14 },
      { p: 32.2, t: 16 }, { p: 34.2, t: 18 }, { p: 36.2, t: 20 }, { p: 38.3, t: 22 },
      { p: 40.5, t: 24 }, { p: 42.8, t: 26 }, { p: 45.1, t: 28 }, { p: 47.5, t: 30 },
      { p: 49.9, t: 32 }, { p: 52.5, t: 34 }, { p: 55.1, t: 36 }, { p: 57.7, t: 38 },
      { p: 60.5, t: 40 }, { p: 63.3, t: 42 }, { p: 66.3, t: 44 }, { p: 69.3, t: 46 },
      { p: 72.3, t: 48 }, { p: 75.5, t: 50 }, { p: 94.6, t: 52 }, { p: 95.6, t: 56 },
      { p: 103, t: 60 }, { p: 110.8, t: 64 }, { p: 119.1, t: 68 }, { p: 126.9, t: 72 },
      { p: 135.8, t: 76 }, { p: 145.4, t: 80 }, { p: 155.1, t: 84 }, { p: 165.2, t: 88 },
      { p: 175.7, t: 92 }, { p: 186.7, t: 96 }, { p: 198.2, t: 100 }, { p: 210.2, t: 104 },
      { p: 222.6, t: 108 }, { p: 235.6, t: 112 }, { p: 249.1, t: 116 }, { p: 263.1, t: 120 },
      { p: 277.7, t: 124 }, { p: 292.8, t: 128 }, { p: 308.6, t: 132 }, { p: 324.7, t: 136 },
      { p: 341.8, t: 140 }, { p: 360, t: 144 }, { p: 378.1, t: 148 },
    ],
    "R-404A": [
      { p: 1.3, t: -48 }, { p: 3, t: -44 }, { p: 4.9, t: -40 }, { p: 7, t: -36 },
      { p: 9.2, t: -32 }, { p: 11.5, t: -28 }, { p: 14.1, t: -24 }, { p: 16.8, t: -20 },
      { p: 19.8, t: -16 }, { p: 22.9, t: -12 }, { p: 26.3, t: -8 }, { p: 29.8, t: -4 },
      { p: 33.7, t: 0 }, { p: 35.7, t: 2 }, { p: 37.7, t: 4 }, { p: 39.8, t: 6 },
      { p: 42, t: 8 }, { p: 44.3, t: 10 }, { p: 46.6, t: 12 }, { p: 49, t: 14 },
      { p: 51.5, t: 16 }, { p: 54, t: 18 }, { p: 56.6, t: 20 }, { p: 59.3, t: 22 },
      { p: 62, t: 24 }, { p: 64.8, t: 26 }, { p: 67.8, t: 28 }, { p: 70.7, t: 30 },
      { p: 73.8, t: 32 }, { p: 77, t: 34 }, { p: 80.2, t: 36 }, { p: 83.5, t: 38 },
      { p: 86.9, t: 40 }, { p: 90.4, t: 42 }, { p: 94, t: 44 }, { p: 97.6, t: 46 },
      { p: 101.4, t: 48 }, { p: 105.3, t: 50 }, { p: 109.2, t: 52 }, { p: 117.4, t: 56 },
      { p: 126, t: 60 }, { p: 135, t: 64 }, { p: 144.4, t: 68 }, { p: 154.3, t: 72 },
      { p: 164.6, t: 76 }, { p: 175.4, t: 80 }, { p: 186.7, t: 84 }, { p: 198.4, t: 88 },
      { p: 210.7, t: 92 }, { p: 223.4, t: 96 }, { p: 236.8, t: 100 }, { p: 250.6, t: 104 },
      { p: 265.1, t: 108 }, { p: 280.1, t: 112 }, { p: 295.8, t: 116 }, { p: 312.1, t: 120 },
      { p: 329, t: 124 }, { p: 346.6, t: 128 }, { p: 364.9, t: 132 }, { p: 383.9, t: 136 },
      { p: 403.7, t: 140 }, { p: 424.3, t: 144 },
    ],
    "R-448A": [
      { p: 6.1, t: -48 }, { p: 7.5, t: -24 }, { p: 9.8, t: -20 }, { p: 13.6, t: -16 },
      { p: 16.4, t: -12 }, { p: 19.4, t: -8 }, { p: 22.6, t: -4 }, { p: 24.3, t: 0 },
      { p: 26, t: 2 }, { p: 27.8, t: 4 }, { p: 29.7, t: 6 }, { p: 31.6, t: 8 },
      { p: 33.6, t: 10 }, { p: 35.7, t: 12 }, { p: 37.8, t: 14 }, { p: 40, t: 16 },
      { p: 42.2, t: 18 }, { p: 44.6, t: 20 }, { p: 47, t: 22 }, { p: 49.4, t: 24 },
      { p: 52, t: 26 }, { p: 54.6, t: 28 }, { p: 57.3, t: 30 }, { p: 60.1, t: 32 },
      { p: 63, t: 34 }, { p: 65.9, t: 36 }, { p: 69, t: 38 }, { p: 72.1, t: 40 },
      { p: 75.3, t: 42 }, { p: 78.6, t: 44 }, { p: 82, t: 46 }, { p: 85.4, t: 48 },
      { p: 89, t: 50 }, { p: 112.1, t: 52 }, { p: 120.5, t: 56 }, { p: 129.4, t: 60 },
      { p: 138.7, t: 64 }, { p: 148.5, t: 68 }, { p: 158.7, t: 72 }, { p: 169.3, t: 76 },
      { p: 180.5, t: 80 }, { p: 192.1, t: 84 }, { p: 204.1, t: 88 }, { p: 216.8, t: 92 },
      { p: 230, t: 96 }, { p: 243.7, t: 100 }, { p: 258, t: 104 }, { p: 272.8, t: 108 },
      { p: 288.3, t: 112 }, { p: 304.3, t: 116 }, { p: 320.9, t: 120 }, { p: 338.2, t: 124 },
      { p: 356.1, t: 128 }, { p: 374.6, t: 132 }, { p: 393.9, t: 136 }, { p: 413.8, t: 140 },
      { p: 434.4, t: 144 },
    ],
    "R-449A": [
      { p: 6.1, t: -48 }, { p: 7.5, t: -24 }, { p: 9.8, t: -20 }, { p: 12.2, t: -16 },
      { p: 14.9, t: -12 }, { p: 17.8, t: -8 }, { p: 20.8, t: -4 }, { p: 24.1, t: 0 },
      { p: 25.9, t: 2 }, { p: 27.7, t: 4 }, { p: 29.5, t: 6 }, { p: 31.4, t: 8 },
      { p: 33.4, t: 10 }, { p: 35.5, t: 12 }, { p: 37.6, t: 14 }, { p: 39.8, t: 16 },
      { p: 42, t: 18 }, { p: 44.3, t: 20 }, { p: 46.7, t: 22 }, { p: 49.2, t: 24 },
      { p: 51.7, t: 26 }, { p: 54.3, t: 28 }, { p: 57, t: 30 }, { p: 59.8, t: 32 },
      { p: 62.7, t: 34 }, { p: 65.6, t: 36 }, { p: 68.6, t: 38 }, { p: 71.7, t: 40 },
      { p: 74.9, t: 42 }, { p: 78.2, t: 44 }, { p: 81.6, t: 46 }, { p: 85, t: 48 },
      { p: 88.6, t: 50 }, { p: 110.3, t: 52 }, { p: 118.7, t: 56 }, { p: 127.4, t: 60 },
      { p: 136.6, t: 64 }, { p: 146.3, t: 68 }, { p: 156.3, t: 72 }, { p: 166.9, t: 76 },
      { p: 177.9, t: 80 }, { p: 189.4, t: 84 }, { p: 201.4, t: 88 }, { p: 213.9, t: 92 },
      { p: 226.9, t: 96 }, { p: 240.5, t: 100 }, { p: 254.6, t: 104 }, { p: 269.3, t: 108 },
      { p: 284.6, t: 112 }, { p: 300.5, t: 116 }, { p: 317, t: 120 }, { p: 334.1, t: 124 },
      { p: 351.8, t: 128 }, { p: 370.2, t: 132 }, { p: 389.3, t: 136 }, { p: 409.1, t: 140 },
      { p: 429.6, t: 144 }, { p: 450.8, t: 148 },
    ],
    "R-454B": [
      { p: 4.1, t: -48 }, { p: 6.2, t: -44 }, { p: 8.4, t: -40 }, { p: 10.8, t: -36 },
      { p: 13.4, t: -32 }, { p: 16.2, t: -28 }, { p: 19.3, t: -24 }, { p: 22.6, t: -20 },
      { p: 26.1, t: -16 }, { p: 29.8, t: -12 }, { p: 33.8, t: -8 }, { p: 38.1, t: -4 },
      { p: 42.7, t: 0 }, { p: 45.1, t: 2 }, { p: 47.6, t: 4 }, { p: 50.1, t: 6 },
      { p: 52.7, t: 8 }, { p: 55.4, t: 10 }, { p: 58.2, t: 12 }, { p: 61.1, t: 14 },
      { p: 64.1, t: 16 }, { p: 67.1, t: 18 }, { p: 70.3, t: 20 }, { p: 73.5, t: 22 },
      { p: 76.8, t: 24 }, { p: 80.3, t: 26 }, { p: 83.8, t: 28 }, { p: 87.4, t: 30 },
      { p: 91.1, t: 32 }, { p: 94.9, t: 34 }, { p: 98.8, t: 36 }, { p: 102.9, t: 38 },
      { p: 107, t: 40 }, { p: 111.2, t: 42 }, { p: 115.6, t: 44 }, { p: 120, t: 46 },
      { p: 124.6, t: 48 }, { p: 129.3, t: 50 }, { p: 134.1, t: 52 }, { p: 144.1, t: 56 },
      { p: 154.6, t: 60 }, { p: 165.6, t: 64 }, { p: 177.2, t: 68 }, { p: 189.3, t: 72 },
      { p: 201.9, t: 76 }, { p: 215.2, t: 80 }, { p: 229, t: 84 }, { p: 243.5, t: 88 },
      { p: 258.6, t: 92 }, { p: 274.4, t: 96 }, { p: 290.9, t: 100 }, { p: 308, t: 104 },
      { p: 326, t: 108 }, { p: 344.6, t: 112 }, { p: 364.1, t: 116 }, { p: 384.3, t: 120 },
      { p: 405.4, t: 124 }, { p: 427.4, t: 128 }, { p: 450.3, t: 132 }, { p: 474.1, t: 136 },
      { p: 498.8, t: 140 }, { p: 524.6, t: 144 }, { p: 551.5, t: 148 },
    ],
    "R-513A": [
      { p: 9.2, t: 0 }, { p: 10.3, t: 2 }, { p: 11.4, t: 4 }, { p: 12.6, t: 6 },
      { p: 13.8, t: 8 }, { p: 15.1, t: 10 }, { p: 16.4, t: 12 }, { p: 17.7, t: 14 },
      { p: 19.1, t: 16 }, { p: 20.6, t: 18 }, { p: 22, t: 20 }, { p: 23.6, t: 22 },
      { p: 25.1, t: 24 }, { p: 26.8, t: 26 }, { p: 28.5, t: 28 }, { p: 30.2, t: 30 },
      { p: 32, t: 32 }, { p: 33.8, t: 34 }, { p: 35.7, t: 36 }, { p: 39.6, t: 40 },
      { p: 41.7, t: 42 }, { p: 43.8, t: 44 }, { p: 46, t: 46 }, { p: 48.2, t: 48 },
      { p: 50.5, t: 50 }, { p: 52.9, t: 52 }, { p: 57.8, t: 56 }, { p: 63, t: 60 },
      { p: 68.5, t: 64 }, { p: 74.2, t: 68 }, { p: 80.2, t: 72 }, { p: 86.6, t: 76 },
      { p: 93.2, t: 80 }, { p: 100.2, t: 84 }, { p: 107.5, t: 88 }, { p: 115.2, t: 92 },
      { p: 123.2, t: 96 }, { p: 131.6, t: 100 }, { p: 140.3, t: 104 }, { p: 149.4, t: 108 },
      { p: 159, t: 112 }, { p: 168.9, t: 116 }, { p: 179.3, t: 120 }, { p: 190.1, t: 124 },
      { p: 201.3, t: 128 }, { p: 213, t: 132 }, { p: 225.1, t: 136 }, { p: 237.8, t: 140 },
      { p: 250.9, t: 144 }, { p: 264.6, t: 148 },
    ],
    "R-422B": [
      { p: 10.3, t: -48 }, { p: 12.5, t: -8 }, { p: 15.2, t: -4 }, { p: 18, t: 0 },
      { p: 19.5, t: 2 }, { p: 21.1, t: 4 }, { p: 22.7, t: 6 }, { p: 24.4, t: 8 },
      { p: 26.1, t: 10 }, { p: 27.8, t: 12 }, { p: 29.7, t: 14 }, { p: 31.6, t: 16 },
      { p: 33.5, t: 18 }, { p: 35.5, t: 20 }, { p: 37.6, t: 22 }, { p: 39.7, t: 24 },
      { p: 41.9, t: 26 }, { p: 44.2, t: 28 }, { p: 46.6, t: 30 }, { p: 49, t: 32 },
      { p: 51.5, t: 34 }, { p: 54, t: 36 }, { p: 56.7, t: 38 }, { p: 59.4, t: 40 },
      { p: 62.1, t: 42 }, { p: 65, t: 44 }, { p: 67.9, t: 46 }, { p: 71, t: 48 },
      { p: 74.1, t: 50 }, { p: 88.6, t: 52 }, { p: 95.6, t: 56 }, { p: 103, t: 60 },
      { p: 110.7, t: 64 }, { p: 118.8, t: 68 }, { p: 127.3, t: 72 }, { p: 136.1, t: 76 },
      { p: 145.4, t: 80 }, { p: 155.1, t: 84 }, { p: 165.2, t: 88 }, { p: 175.2, t: 92 },
      { p: 186.7, t: 96 }, { p: 198.2, t: 100 }, { p: 210.2, t: 104 }, { p: 222.6, t: 108 },
      { p: 235.6, t: 112 }, { p: 249.1, t: 116 }, { p: 263.1, t: 120 }, { p: 277.7, t: 124 },
      { p: 292.8, t: 128 }, { p: 308.6, t: 132 }, { p: 324.9, t: 136 }, { p: 341.8, t: 140 },
      { p: 359.4, t: 144 }, { p: 377.7, t: 148 },
    ],
    "R-454C": [
      { p: 0.8, t: -48 }, { p: 2.5, t: -44 }, { p: 4.3, t: -40 }, { p: 6.2, t: -36 },
      { p: 8.4, t: -32 }, { p: 10.6, t: -28 }, { p: 13.1, t: -24 }, { p: 15.7, t: -20 },
      { p: 18.5, t: -16 }, { p: 21.5, t: -12 }, { p: 24.7, t: -8 }, { p: 28.1, t: -4 },
      { p: 31.8, t: 0 }, { p: 33.7, t: 2 }, { p: 35.6, t: 4 }, { p: 37.7, t: 6 },
      { p: 39.8, t: 8 }, { p: 41.9, t: 10 }, { p: 44.1, t: 12 }, { p: 46.4, t: 14 },
      { p: 48.7, t: 16 }, { p: 51.1, t: 18 }, { p: 53.6, t: 20 }, { p: 56.2, t: 22 },
      { p: 58.8, t: 24 }, { p: 61.5, t: 26 }, { p: 64.2, t: 28 }, { p: 67.1, t: 30 },
      { p: 70, t: 32 }, { p: 73, t: 34 }, { p: 76, t: 36 }, { p: 79.2, t: 38 },
      { p: 82.4, t: 40 }, { p: 85.7, t: 42 }, { p: 89.1, t: 44 }, { p: 92.5, t: 46 },
      { p: 96.1, t: 48 }, { p: 99.7, t: 50 }, { p: 103.5, t: 52 }, { p: 111.2, t: 56 },
      { p: 119.3, t: 60 }, { p: 127.7, t: 64 }, { p: 136.6, t: 68 }, { p: 145.8, t: 72 },
      { p: 155.5, t: 76 }, { p: 165.6, t: 80 }, { p: 176.1, t: 84 }, { p: 187, t: 88 },
      { p: 198.4, t: 92 }, { p: 210.2, t: 96 }, { p: 222.5, t: 100 }, { p: 235.4, t: 104 },
      { p: 248.6, t: 108 }, { p: 262.4, t: 112 }, { p: 276.7, t: 116 }, { p: 291.6, t: 120 },
      { p: 306.9, t: 124 }, { p: 322.8, t: 128 }, { p: 339.3, t: 132 }, { p: 356.3, t: 136 },
      { p: 373.9, t: 140 }, { p: 392.1, t: 144 }, { p: 410.9, t: 148 },
    ],
    "R-407A": [
      { p: 30, t: -10 }, { p: 50, t: 10 }, { p: 70, t: 25 }, { p: 90, t: 37 },
      { p: 110, t: 47 }, { p: 130, t: 55 }, { p: 160, t: 66 }, { p: 200, t: 78 },
      { p: 250, t: 91 }, { p: 300, t: 102 },
    ],
    "R-290": [
      { p: 30, t: -20 }, { p: 50, t: 2 }, { p: 70, t: 18 }, { p: 90, t: 31 },
      { p: 110, t: 42 }, { p: 130, t: 51 }, { p: 150, t: 59 }, { p: 175, t: 68 },
      { p: 200, t: 76 },
    ],
    "R-422D": [
      { p: 30, t: -8 }, { p: 50, t: 14 }, { p: 70, t: 30 }, { p: 90, t: 42 },
      { p: 110, t: 52 }, { p: 130, t: 60 }, { p: 160, t: 71 }, { p: 200, t: 83 },
      { p: 250, t: 96 }, { p: 300, t: 107 },
    ],
    "R-452B": [
      { p: 50, t: -12 }, { p: 75, t: 5 }, { p: 100, t: 18 }, { p: 125, t: 29 },
      { p: 150, t: 38 }, { p: 175, t: 46 }, { p: 200, t: 53 }, { p: 250, t: 65 },
      { p: 300, t: 76 }, { p: 350, t: 85 }, { p: 400, t: 93 },
    ],
    "R-507A": [
      { p: 20, t: -25 }, { p: 40, t: -3 }, { p: 60, t: 13 }, { p: 80, t: 25 },
      { p: 100, t: 35 }, { p: 120, t: 43 }, { p: 150, t: 54 }, { p: 175, t: 61 },
      { p: 200, t: 68 }, { p: 250, t: 79 }, { p: 300, t: 89 },
    ],
    "R-1234yf": [
      { p: 10, t: -8 }, { p: 20, t: 18 }, { p: 30, t: 35 }, { p: 40, t: 48 },
      { p: 50, t: 58 }, { p: 60, t: 67 }, { p: 80, t: 81 }, { p: 100, t: 93 },
      { p: 120, t: 103 },
    ],
    "R-1234ze": [
      { p: 10, t: -2 }, { p: 15, t: 14 }, { p: 20, t: 26 }, { p: 30, t: 44 },
      { p: 40, t: 57 }, { p: 50, t: 68 }, { p: 60, t: 77 }, { p: 80, t: 92 },
      { p: 100, t: 105 },
    ],
    "R-123": [
      { p: 2, t: 10 }, { p: 3, t: 30 }, { p: 5, t: 52 }, { p: 7, t: 68 },
      { p: 10, t: 86 }, { p: 15, t: 105 }, { p: 20, t: 120 },
    ],
    "R-744 (CO2)": [
      { p: 200, t: -20 }, { p: 300, t: 5 }, { p: 400, t: 23 }, { p: 500, t: 37 },
      { p: 600, t: 49 }, { p: 700, t: 59 }, { p: 800, t: 68 }, { p: 900, t: 76 },
      { p: 1000, t: 83 }, { p: 1100, t: 88 },
    ],
  };
  const table = tables[refrigerant];
  if (!table) return null;
  if (pressure <= table[0].p) return table[0].t;
  if (pressure >= table[table.length - 1].p) return table[table.length - 1].t;
  for (let i = 0; i < table.length - 1; i++) {
    if (pressure >= table[i].p && pressure <= table[i + 1].p) {
      const r = (pressure - table[i].p) / (table[i + 1].p - table[i].p);
      return Math.round((table[i].t + r * (table[i + 1].t - table[i].t)) * 10) / 10;
    }
  }
  return null;
}

function runServerDiagnostics(reading: any, refrigerant: string, systemType: string, session: any) {
  const checks: any[] = [];
  const isTXV = session.meteringDevice === "TXV" || session.meteringDevice === "EEV";

  if (reading.lowPressure != null && reading.suctionLineTemp != null) {
    const sh = calculateSuperheat(reading.lowPressure, reading.suctionLineTemp, refrigerant);
    if (sh !== null) {
      const targetMin = isTXV ? 5 : 8;
      const targetMax = isTXV ? 15 : 20;
      let status = "pass", message = "Superheat is within normal range", severity = "info";
      if (sh < 3) { status = "fail"; severity = "critical"; message = "Superheat dangerously low - risk of liquid slugging compressor."; }
      else if (sh < targetMin) { status = "warning"; severity = "warning"; message = "Superheat slightly low."; }
      else if (sh > targetMax + 5) { status = "fail"; severity = "critical"; message = "Superheat too high - possible undercharge."; }
      else if (sh > targetMax) { status = "warning"; severity = "warning"; message = "Superheat slightly high."; }
      checks.push({ category: "Refrigerant Charge", parameter: "Superheat", value: sh, unit: "°F", status, targetMin, targetMax, message, severity });
    }
  }

  if (reading.highPressure != null && reading.liquidLineTemp != null) {
    const sc = calculateSubcooling(reading.highPressure, reading.liquidLineTemp, refrigerant);
    if (sc !== null) {
      let status = "pass", message = "Subcooling is within normal range", severity = "info";
      if (sc < 3) { status = "fail"; severity = "critical"; message = "Subcooling too low - possible undercharge."; }
      else if (sc < 5) { status = "warning"; severity = "warning"; message = "Subcooling slightly low."; }
      else if (sc > 18) { status = "fail"; severity = "critical"; message = "Subcooling too high - possible overcharge."; }
      else if (sc > 14) { status = "warning"; severity = "warning"; message = "Subcooling slightly high."; }
      checks.push({ category: "Refrigerant Charge", parameter: "Subcooling", value: sc, unit: "°F", status, targetMin: 5, targetMax: 14, message, severity });
    }
  }

  if (reading.lowPressure != null && reading.highPressure != null) {
    const atm = reading.atmosphericPressure || 14.696;
    const cr = Math.round(((reading.highPressure + atm) / (reading.lowPressure + atm)) * 10) / 10;
    let status = "pass", message = "Compression ratio is within normal range", severity = "info";
    if (cr > 4.0) { status = "fail"; severity = "critical"; message = "Compression ratio too high."; }
    else if (cr > 3.5) { status = "warning"; severity = "warning"; message = "Compression ratio elevated."; }
    checks.push({ category: "Compressor", parameter: "Compression Ratio", value: cr, unit: ":1", status, targetMin: 2.0, targetMax: 3.5, message, severity });
  }

  if (reading.returnTemp != null && reading.supplyTemp != null) {
    const dt = Math.round((reading.returnTemp - reading.supplyTemp) * 10) / 10;
    let status = "pass", message = "Temperature split is within normal range", severity = "info";
    if (dt < 14) { status = "fail"; severity = "critical"; message = "Temperature split too low."; }
    else if (dt > 22) { status = "fail"; severity = "critical"; message = "Temperature split too high."; }
    else if (dt < 16 || dt > 20) { status = "warning"; severity = "warning"; message = dt < 16 ? "Temp split slightly low." : "Temp split slightly high."; }
    checks.push({ category: "Air Distribution", parameter: "Temperature Split", value: dt, unit: "°F", status, targetMin: 16, targetMax: 20, message, severity });
  }

  if (reading.totalExternalStaticPressure != null) {
    const sp = reading.totalExternalStaticPressure;
    let status = "pass", message = "Static pressure is within normal range", severity = "info";
    if (sp > 0.8) { status = "fail"; severity = "critical"; message = "Static pressure too high."; }
    else if (sp > 0.5) { status = "warning"; severity = "warning"; message = "Static pressure elevated."; }
    checks.push({ category: "Air Distribution", parameter: "Total External Static Pressure", value: sp, unit: "inH2O", status, targetMin: 0.2, targetMax: 0.5, message, severity });
  }

  if (reading.dischargeLineTemp != null) {
    let status = "pass", message = "Discharge temperature is normal", severity = "info";
    if (reading.dischargeLineTemp > 250) { status = "fail"; severity = "critical"; message = "Discharge temp dangerously high."; }
    else if (reading.dischargeLineTemp > 225) { status = "warning"; severity = "warning"; message = "Discharge temp elevated."; }
    checks.push({ category: "Compressor", parameter: "Discharge Line Temp", value: reading.dischargeLineTemp, unit: "°F", status, targetMin: 140, targetMax: 225, message, severity });
  }

  if (reading.condenserVoltage != null) {
    let status = "pass", message = "Condenser voltage in range", severity = "info";
    if (reading.condenserVoltage < 207 || reading.condenserVoltage > 253) { status = "fail"; severity = "critical"; message = "Voltage out of range."; }
    else if (reading.condenserVoltage < 215 || reading.condenserVoltage > 245) { status = "warning"; severity = "warning"; message = "Voltage approaching limits."; }
    checks.push({ category: "Electrical System", parameter: "Condenser Voltage", value: reading.condenserVoltage, unit: "V", status, targetMin: 207, targetMax: 253, message, severity });
  }

  if (reading.airflowEstimated != null && session.nominalTonnage) {
    const cfmPerTon = reading.airflowEstimated / session.nominalTonnage;
    let status = "pass", message = `Airflow: ${Math.round(cfmPerTon)} CFM/ton`, severity = "info";
    if (cfmPerTon < 300) { status = "fail"; severity = "critical"; message = `Low airflow: ${Math.round(cfmPerTon)} CFM/ton.`; }
    else if (cfmPerTon < 350) { status = "warning"; severity = "warning"; message = `Airflow slightly low: ${Math.round(cfmPerTon)} CFM/ton.`; }
    checks.push({ category: "Air Distribution", parameter: "Estimated Airflow", value: reading.airflowEstimated, unit: "SCFM", status, targetMin: 350 * session.nominalTonnage, targetMax: 400 * session.nominalTonnage, message, severity });
  }

  return checks;
}

function generateRecommendations(checks: any[]): string[] {
  const recs: string[] = [];
  const get = (param: string) => checks.find((c: any) => c.parameter === param);

  const sh = get("Superheat");
  const sc = get("Subcooling");
  const cr = get("Compression Ratio");
  const dt = get("Temperature Split");
  const esp = get("Total External Static Pressure");
  const dlt = get("Discharge Line Temp");
  const cv = get("Condenser Voltage");
  const av = get("AHU Voltage");
  const af = get("Estimated Airflow");

  const shVal = sh?.value ?? null;
  const scVal = sc?.value ?? null;
  const crVal = cr?.value ?? null;
  const dtVal = dt?.value ?? null;
  const espVal = esp?.value ?? null;
  const dltVal = dlt?.value ?? null;

  const isBad = (c: any) => c && (c.status === "fail" || c.status === "warning");
  const shHigh = isBad(sh) && shVal !== null && shVal > 15;
  const shLow = isBad(sh) && shVal !== null && shVal < 5;
  const scHigh = isBad(sc) && scVal !== null && scVal > 14;
  const scLow = isBad(sc) && scVal !== null && scVal < 5;
  const crHigh = isBad(cr) && crVal !== null && crVal > 3.5;
  const espHigh = isBad(esp) && espVal !== null && espVal > 0.5;
  const dtLow = isBad(dt) && dtVal !== null && dtVal < 14;
  const dtHigh = isBad(dt) && dtVal !== null && dtVal > 22;
  const dltHigh = isBad(dlt) && dltVal !== null && dltVal > 225;
  const afLow = isBad(af);

  if (shHigh && scLow) {
    recs.push(`High superheat (${shVal}°F) combined with low subcooling (${scVal}°F) is a classic indicator of insufficient refrigerant charge. Perform a leak search on all brazed joints, service valves, and the evaporator coil. If no leaks are found, weigh in refrigerant per manufacturer specifications.`);
  } else if (shLow && scHigh) {
    recs.push(`Low superheat (${shVal}°F) and high subcooling (${scVal}°F) indicate excessive refrigerant charge. Risk of liquid slugging the compressor. Recover excess refrigerant and weigh charge to manufacturer specs. If a TXV system, verify the TXV sensing bulb is properly insulated and mounted at 4 or 8 o'clock on the suction line.`);
  } else if (shHigh) {
    if (espHigh || afLow) {
      recs.push(`High superheat (${shVal}°F) with ${espHigh ? `elevated static pressure (${espVal} inH₂O)` : "low airflow"} suggests restricted airflow across the evaporator. Check: dirty air filter, dirty evaporator coil, closed supply registers, undersized return grille, collapsed flex duct, or incorrect blower speed. Correct airflow first, then reassess superheat.`);
    } else {
      recs.push(`Superheat reading of ${shVal}°F is above the target range. Possible causes: low refrigerant charge, metering device restriction, or partially blocked liquid line filter-drier. On piston systems, verify correct piston orifice size.`);
    }
  } else if (shLow) {
    recs.push(`Superheat of ${shVal}°F risks liquid refrigerant reaching the compressor. On TXV systems: check sensing bulb contact and insulation. On piston systems: verify correct piston size and check for overcharge. Monitor compressor amperage for signs of liquid slugging.`);
  }

  if (scHigh && !shLow) {
    recs.push(`Subcooling of ${scVal}°F exceeds target. Check filter-drier for temperature drop (>2°F = restriction). Also check for kinked liquid line, closed service valve, or non-condensables in the system.`);
  } else if (scLow && !shHigh) {
    recs.push(`Subcooling of ${scVal}°F is below target. Check condenser for dirty coils, restricted airflow, debris within 2 feet, and correct fan rotation. Verify refrigerant charge.`);
  }

  if (crHigh) {
    recs.push(`Compression ratio of ${crVal}:1 exceeds normal range (2.0-3.5:1). Check condenser coil cleanliness, condenser fan operation, and evaporator airflow. High compression ratios reduce compressor oil viscosity and can lead to premature failure.`);
  }

  if (dltHigh) {
    recs.push(`Discharge line temperature of ${dltVal}°F exceeds safe limits. ${dltVal! > 250 ? "IMMEDIATE ACTION REQUIRED - risk of compressor oil breakdown." : "Monitor closely."} Check: refrigerant charge, condenser airflow, condenser fan, non-condensables, and compressor valve wear. Temps above 225°F accelerate oil carbonization.`);
  }

  if (dtHigh) {
    recs.push(`Temperature split of ${dtVal}°F exceeds normal range (14-22°F), indicating insufficient airflow. Check: dirty air filter, dirty/iced evaporator coil, blower speed setting, blower wheel buildup, closed supply registers, crushed flex duct, and return grille sizing.`);
  } else if (dtLow) {
    recs.push(`Temperature split of ${dtVal}°F is below normal range (14-22°F), indicating reduced cooling capacity. Possible causes: low refrigerant charge, excessive airflow (blower set too high), dirty condenser, or compressor not running at full capacity.`);
  }

  if (espHigh && !dtHigh) {
    recs.push(`Total external static pressure of ${espVal} inH₂O exceeds 0.5 inH₂O maximum. Check: dirty air filter, undersized ductwork, excessive duct length, closed dampers, and undersized return grille.`);
  }

  if (isBad(cv) && cv.value !== null) {
    const low = cv.value < 215;
    recs.push(`Condenser voltage of ${cv.value}V is ${low ? "below" : "above"} acceptable range. ${low ? "Low voltage increases amperage draw and causes motor overheating. Check wire gauge, loose connections, and shared circuits." : "High voltage can damage capacitors and control boards. Check utility supply and transformer taps."}`);
  }

  if (isBad(av) && av.value !== null) {
    recs.push(`Air handler voltage of ${av.value}V is outside acceptable range. Check electrical connections, circuit breaker, wire gauge, and transformer output. Incorrect voltage affects blower motor speed and can damage ECM controllers.`);
  }

  if (afLow && !dtHigh && !espHigh) {
    recs.push("Estimated airflow is below 350-400 CFM/ton target. Low airflow reduces capacity, risks coil icing, and increases indoor humidity. Check filter, blower speed, duct sizing, and return grille area (min 2 sq ft per ton).");
  }

  if (shHigh && dltHigh && crHigh) {
    recs.push("CRITICAL: High superheat + high discharge temp + high compression ratio = compressor operating under severe stress. Immediate service needed. Prioritize: (1) condenser fan/coil, (2) refrigerant charge, (3) evaporator airflow. Continued operation risks compressor failure.");
  }

  if (espHigh && shHigh && dtHigh) {
    recs.push("CRITICAL: High static pressure + high superheat + high temp split all point to severe airflow restriction as the primary issue. Fix airflow FIRST (filter, coil, ductwork) before adjusting refrigerant charge.");
  }

  if (checks.every((c: any) => c.status === "pass" || c.status === "info")) {
    recs.push("All measured parameters are within acceptable ranges. System is operating as designed. Document these baseline readings for future comparison. Schedule preventive maintenance per manufacturer recommendations.");
  }

  return recs;
}

export async function registerRoutes(
  httpServer: Server,
  app: Express
): Promise<Server> {

  setupWebSocket(httpServer);

  const allSessions = await storage.getSessions();
  for (const s of allSessions) {
    if (s.shareToken) {
      authorizeSession(s.id);
    }
  }

  app.get("/api/ios-files/:filename", (req, res) => {
    const allowed: Record<string, string> = {
      "AppDelegate.swift": path.join(process.cwd(), "ios/App/App/AppDelegate.swift"),
      "Info.plist": path.join(process.cwd(), "ios/App/App/Info.plist"),
      "capacitor.config.json": path.join(process.cwd(), "ios/App/App/capacitor.config.json"),
    };
    const filePath = allowed[req.params.filename];
    if (!filePath || !fs.existsSync(filePath)) {
      return res.status(404).send("File not found");
    }
    res.type("text/plain").send(fs.readFileSync(filePath, "utf-8"));
  });

  app.get("/api/sessions", async (_req, res) => {
    const sessions = await storage.getSessions();
    res.json(sessions);
  });

  app.get("/api/sessions/:id", async (req, res) => {
    const session = await storage.getSession(req.params.id);
    if (!session) return res.status(404).json({ message: "Session not found" });
    res.json(session);
  });

  app.post("/api/sessions", async (req, res) => {
    const parsed = insertTestSessionSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: parsed.error.message });
    const session = await storage.createSession(parsed.data);
    res.status(201).json(session);
  });

  app.patch("/api/sessions/:id", async (req, res) => {
    const session = await storage.updateSession(req.params.id, req.body);
    if (!session) return res.status(404).json({ message: "Session not found" });
    broadcastToSession(req.params.id, { type: "session_update", session });
    res.json(session);
  });

  app.post("/api/sessions/:id/scan-equipment", async (req, res) => {
    try {
      const session = await storage.getSession(req.params.id);
      if (!session) return res.status(404).json({ message: "Session not found" });

      const { imageBase64, unitType } = req.body;
      if (!imageBase64 || !unitType) {
        return res.status(400).json({ message: "imageBase64 and unitType (outdoor|indoor) are required" });
      }
      if (unitType !== "outdoor" && unitType !== "indoor") {
        return res.status(400).json({ message: "unitType must be 'outdoor' or 'indoor'" });
      }
      if (typeof imageBase64 !== "string") {
        return res.status(400).json({ message: "imageBase64 must be a string" });
      }
      const MAX_IMAGE_SIZE = 10 * 1024 * 1024;
      if (imageBase64.length > MAX_IMAGE_SIZE) {
        return res.status(413).json({ message: "Image too large. Maximum size is 10MB." });
      }

      const base64Data = imageBase64.replace(/^data:image\/\w+;base64,/, "");

      const prompt = `You are an expert HVAC technician. Analyze this photo of an HVAC ${unitType} unit nameplate/data plate.

Extract the following information:
- manufacturer (brand name)
- modelNumber (full model number exactly as printed)
- serialNumber (full serial number exactly as printed)
- refrigerantType (e.g. R-410A, R-22, R-32)
- tonnage (nominal cooling capacity in tons, decode from model number if visible)
- seerRating (SEER or SEER2 rating if visible)
- voltage (rated voltage)
- minCircuitAmpacity (MCA if visible)
- maxFuseSize (MOCP/max fuse if visible)
- rla (rated load amps if visible)
- lra (locked rotor amps if visible)
- yearManufactured (decode from serial number if possible)

Return ONLY valid JSON with these fields. Use null for any field you cannot determine. Do not include any explanation or markdown formatting.

Example response:
{"manufacturer":"Carrier","modelNumber":"24ACC636A003","serialNumber":"2419E12345","refrigerantType":"R-410A","tonnage":3,"seerRating":"16","voltage":"208/230","minCircuitAmpacity":"20","maxFuseSize":"30","rla":"12.5","lra":"65","yearManufactured":"2024"}`;

      const response = await ai.models.generateContent({
        model: "gemini-2.5-flash",
        contents: [{
          role: "user",
          parts: [
            { text: prompt },
            { inlineData: { mimeType: "image/jpeg", data: base64Data } }
          ]
        }]
      });

      const text = response.candidates?.[0]?.content?.parts?.[0]?.text || "";
      const jsonMatch = text.match(/\{[\s\S]*\}/);
      if (!jsonMatch) {
        return res.status(422).json({ message: "Could not extract equipment data from image", raw: text });
      }

      const equipmentData = JSON.parse(jsonMatch[0]);

      const updateData: Record<string, any> = {};
      const prefix = unitType === "outdoor" ? "outdoorUnit" : "indoorUnit";
      if (equipmentData.manufacturer) updateData[`${prefix}Make`] = equipmentData.manufacturer;
      if (equipmentData.modelNumber) updateData[`${prefix}Model`] = equipmentData.modelNumber;
      if (equipmentData.serialNumber) updateData[`${prefix}Serial`] = equipmentData.serialNumber;

      const specs: Record<string, any> = {};
      for (const key of ["refrigerantType", "tonnage", "seerRating", "voltage", "minCircuitAmpacity", "maxFuseSize", "rla", "lra", "yearManufactured"]) {
        if (equipmentData[key] != null) specs[key] = equipmentData[key];
      }
      if (Object.keys(specs).length > 0) updateData[`${prefix}Specs`] = specs;

      if (equipmentData.refrigerantType && unitType === "outdoor") {
        const normalizedRef = equipmentData.refrigerantType.toUpperCase().replace(/\s+/g, "");
        const matchedRef = ["R-22","R-32","R-134a","R-290","R-404A","R-407A","R-407C","R-410A","R-422D","R-427A","R-438A","R-448A","R-449A","R-452B","R-454B","R-507A","R-513A","R-1234yf","R-1234ze"].find(
          r => r.toUpperCase().replace(/\s+/g, "") === normalizedRef
        );
        if (matchedRef) updateData.refrigerantType = matchedRef;
      }
      if (equipmentData.tonnage && unitType === "outdoor") {
        const ton = parseFloat(equipmentData.tonnage);
        if (!isNaN(ton)) updateData.nominalTonnage = ton;
      }
      if (equipmentData.seerRating && unitType === "outdoor") {
        const seerVal = String(equipmentData.seerRating).replace(/[^0-9.]/g, "");
        if (seerVal) updateData.seerRating = seerVal;
      }

      const updatedSession = await storage.updateSession(req.params.id, updateData);
      broadcastToSession(req.params.id, { type: "session_update", session: updatedSession });

      res.json({ equipmentData, updatedSession });
    } catch (err: any) {
      console.error("Equipment scan error:", err);
      res.status(500).json({ message: "Failed to analyze equipment photo", error: err.message });
    }
  });

  app.post("/api/sessions/:id/share", async (req, res) => {
    const session = await storage.getSession(req.params.id);
    if (!session) return res.status(404).json({ message: "Session not found" });
    const token = session.shareToken || crypto.randomBytes(16).toString("hex");
    if (!session.shareToken) {
      await storage.updateSession(req.params.id, { shareToken: token });
    }
    authorizeSession(session.id);
    res.json({ shareToken: token });
  });

  app.delete("/api/sessions/:id/share", async (req, res) => {
    const session = await storage.getSession(req.params.id);
    if (!session) return res.status(404).json({ message: "Session not found" });
    await storage.updateSession(req.params.id, { shareToken: null });
    revokeSession(session.id);
    res.json({ success: true });
  });

  app.get("/api/shared/:token", async (req, res) => {
    const session = await storage.getSessionByShareToken(req.params.token);
    if (!session) return res.status(404).json({ message: "Shared session not found" });
    authorizeSession(session.id);
    const readings = await storage.getReadingsBySession(session.id);
    const diagnostics = await storage.getDiagnosticsBySession(session.id);
    res.json({ session, readings, diagnostics });
  });

  app.get("/api/sessions/:id/readings", async (req, res) => {
    const readings = await storage.getReadingsBySession(req.params.id);
    res.json(readings);
  });

  app.get("/api/sessions/:id/diagnostics", async (req, res) => {
    const diagnostics = await storage.getDiagnosticsBySession(req.params.id);
    res.json(diagnostics);
  });

  app.post("/api/readings", async (req, res) => {
    const body = req.body;
    const session = await storage.getSession(body.sessionId);
    if (!session) return res.status(404).json({ message: "Session not found" });

    if (body.lowPressure != null && body.suctionLineTemp != null && body.superheat == null) {
      const sh = calculateSuperheat(body.lowPressure, body.suctionLineTemp, session.refrigerantType);
      if (sh !== null) body.superheat = sh;
    }
    if (body.highPressure != null && body.liquidLineTemp != null && body.subcooling == null) {
      const sc = calculateSubcooling(body.highPressure, body.liquidLineTemp, session.refrigerantType);
      if (sc !== null) body.subcooling = sc;
    }
    if (body.lowPressure != null && body.highPressure != null && body.compressionRatio == null) {
      const atm = body.atmosphericPressure || 14.696;
      body.compressionRatio = Math.round(((body.highPressure + atm) / (body.lowPressure + atm)) * 10) / 10;
    }

    const parsed = insertReadingSchema.safeParse(body);
    if (!parsed.success) return res.status(400).json({ message: parsed.error.message });

    if (session.status === "completed") {
      await storage.updateSession(session.id, { status: "active", completedAt: null });
      broadcastToSession(session.id, { type: "session_update", session: { ...session, status: "active", completedAt: null } });
    }

    const reading = await storage.createReading(parsed.data);

    await storage.deleteDiagnosticsBySession(session.id);
    const checks = runServerDiagnostics(reading, session.refrigerantType, session.systemType, session);
    for (const check of checks) {
      await storage.createDiagnosticResult({
        sessionId: session.id,
        readingId: reading.id,
        category: check.category,
        parameter: check.parameter,
        value: check.value,
        unit: check.unit,
        status: check.status,
        targetMin: check.targetMin,
        targetMax: check.targetMax,
        message: check.message,
        severity: check.severity,
      });
    }

    broadcastToSession(session.id, {
      type: "reading_update",
      reading,
      diagnostics: checks,
    });

    res.status(201).json(reading);
  });

  app.get("/api/diagnostics/recent", async (_req, res) => {
    const diagnostics = await storage.getRecentDiagnostics(50);
    res.json(diagnostics);
  });

  app.get("/api/address-autocomplete", async (req, res) => {
    const input = req.query.input as string;
    if (!input || input.length < 3) return res.json([]);
    const apiKey = process.env.GOOGLE_MAPS_API_KEY;
    if (!apiKey) return res.json([]);
    try {
      const url = `https://maps.googleapis.com/maps/api/place/autocomplete/json?input=${encodeURIComponent(input)}&types=address&components=country:us&key=${apiKey}`;
      const response = await fetch(url);
      const data = await response.json() as any;
      if (data.predictions) {
        res.json(data.predictions.map((p: any) => ({
          description: p.description,
          placeId: p.place_id,
        })));
      } else {
        res.json([]);
      }
    } catch {
      res.json([]);
    }
  });

  app.get("/api/reports", async (_req, res) => {
    const reps = await storage.getReports();
    res.json(reps);
  });

  app.get("/api/reports/:id", async (req, res) => {
    const report = await storage.getReport(req.params.id);
    if (!report) return res.status(404).json({ message: "Report not found" });
    res.json(report);
  });

  app.patch("/api/reports/:id", async (req, res) => {
    const report = await storage.getReport(req.params.id);
    if (!report) return res.status(404).json({ message: "Report not found" });

    const { title, summary, readingsSummary, performanceCalcs, recommendations, diagnosticData, overallStatus } = req.body;
    const updateData: any = {};
    if (title !== undefined) updateData.title = title;
    if (summary !== undefined) updateData.summary = summary;
    if (readingsSummary !== undefined) updateData.readingsSummary = readingsSummary;
    if (performanceCalcs !== undefined) updateData.performanceCalcs = performanceCalcs;
    if (recommendations !== undefined) updateData.recommendations = recommendations;
    if (diagnosticData !== undefined) updateData.diagnosticData = diagnosticData;
    if (overallStatus !== undefined) updateData.overallStatus = overallStatus;

    const updated = await storage.updateReport(req.params.id, updateData);
    res.json(updated);
  });

  app.delete("/api/reports/:id", async (req, res) => {
    await storage.deleteReport(req.params.id);
    res.json({ message: "Report deleted" });
  });

  app.post("/api/sessions/:id/report", async (req, res) => {
    const session = await storage.getSession(req.params.id);
    if (!session) return res.status(404).json({ message: "Session not found" });

    const latestReading = await storage.getLatestReading(session.id);
    if (!latestReading) return res.status(400).json({ message: "No readings to generate report" });

    const diagnostics = await storage.getDiagnosticsBySession(session.id);
    const overallStatus = diagnostics.some(d => d.status === "fail") ? "fail"
      : diagnostics.some(d => d.status === "warning") ? "warning" : "pass";

    const recommendations = generateRecommendations(diagnostics);

    const tons = session.nominalTonnage || 3;
    const btu = tons * 12000;
    const isTXV = session.meteringDevice === "TXV" || session.meteringDevice === "EEV"
      || session.meteringDevice === "TXV (Thermostatic Expansion Valve)" || session.meteringDevice === "EEV (Electronic Expansion Valve)";
    const superheatTargetMin = isTXV ? 5 : 8;
    const superheatTargetMax = isTXV ? 15 : 20;
    const superheatTarget = Math.round((superheatTargetMin + superheatTargetMax) / 2 * 10) / 10;
    const subcoolingTarget = isTXV ? 10 : 10;

    let tempSplitTarget = null;
    let tempSplitActual = null;
    if (latestReading.returnTemp != null && latestReading.outdoorAirTemp != null) {
      const base = 20 - (latestReading.outdoorAirTemp - 80) * 0.1;
      tempSplitTarget = Math.round(base * 10) / 10;
    }
    if (latestReading.returnTemp != null && latestReading.supplyTemp != null) {
      tempSplitActual = Math.round((latestReading.returnTemp - latestReading.supplyTemp) * 10) / 10;
    }

    let totalPower = null;
    const cp = latestReading.condenserPower ?? (latestReading.condenserVoltage && latestReading.condenserAmperage && latestReading.condenserPowerFactor
      ? latestReading.condenserVoltage * latestReading.condenserAmperage * latestReading.condenserPowerFactor : null);
    const ap = latestReading.ahuPower ?? (latestReading.ahuVoltage && latestReading.ahuAmperage && latestReading.ahuPowerFactor
      ? latestReading.ahuVoltage * latestReading.ahuAmperage * latestReading.ahuPowerFactor : null);
    if (cp != null || ap != null) totalPower = (cp || 0) + (ap || 0);

    let fanEfficacy = null;
    if (latestReading.airflowEstimated != null && ap != null && ap > 0) {
      fanEfficacy = Math.round((latestReading.airflowEstimated / ap) * 10) / 10;
    }

    let sensibleCapacity = null;
    let dehumidification = null;
    if (latestReading.returnTemp != null && latestReading.supplyTemp != null && latestReading.airflowEstimated != null) {
      sensibleCapacity = Math.round(1.08 * latestReading.airflowEstimated * (latestReading.returnTemp - latestReading.supplyTemp));
    }
    if (latestReading.returnWetBulb != null && latestReading.supplyWetBulb != null) {
      dehumidification = latestReading.returnWetBulb > latestReading.supplyWetBulb ? "Yes" : "No";
    }

    const normalizedBtu = Math.round(tons * 12000 * (latestReading.outdoorAirTemp != null ? (1 - (latestReading.outdoorAirTemp - 95) * 0.01) : 1));
    const normalizedTons = Math.round(normalizedBtu / 12000 * 10) / 10;

    let sensibleHeatRatio = null;
    if (sensibleCapacity != null && btu > 0) {
      sensibleHeatRatio = Math.round((sensibleCapacity / btu) * 100) / 100;
    }

    let filterFaceVelocity = null;

    const report = await storage.createReport({
      sessionId: session.id,
      title: `A/C System Test - ${session.name}`,
      summary: `${session.systemType} system using ${session.refrigerantType}. ${diagnostics.length} diagnostic checks performed.`,
      overallStatus,
      diagnosticData: diagnostics.map(d => ({
        category: d.category, parameter: d.parameter, value: d.value,
        unit: d.unit, status: d.status, targetMin: d.targetMin, targetMax: d.targetMax,
        message: d.message,
      })),
      readingsSummary: {
        lowPressure: latestReading.lowPressure,
        highPressure: latestReading.highPressure,
        lowSatTemp: latestReading.lowPressure ? getSatTemp(latestReading.lowPressure, session.refrigerantType) : null,
        highSatTemp: latestReading.highPressure ? getSatTemp(latestReading.highPressure, session.refrigerantType) : null,
        suctionLineTemp: latestReading.suctionLineTemp,
        liquidLineTemp: latestReading.liquidLineTemp,
        dischargeLineTemp: latestReading.dischargeLineTemp,
        outdoorAirTemp: latestReading.outdoorAirTemp,
        superheat: latestReading.superheat,
        superheatTarget,
        subcooling: latestReading.subcooling,
        subcoolingTarget,
        compressionRatio: latestReading.compressionRatio,
        returnTemp: latestReading.returnTemp,
        returnRh: latestReading.returnRh,
        returnWetBulb: latestReading.returnWetBulb,
        supplyTemp: latestReading.supplyTemp,
        supplyRh: latestReading.supplyRh,
        supplyWetBulb: latestReading.supplyWetBulb,
        airflowEstimated: latestReading.airflowEstimated,
        totalExternalStaticPressure: latestReading.totalExternalStaticPressure,
        condenserVoltage: latestReading.condenserVoltage,
        condenserAmperage: latestReading.condenserAmperage,
        condenserPowerFactor: latestReading.condenserPowerFactor,
        condenserPower: latestReading.condenserPower,
        ahuVoltage: latestReading.ahuVoltage,
        ahuAmperage: latestReading.ahuAmperage,
        ahuPowerFactor: latestReading.ahuPowerFactor,
        ahuPower: latestReading.ahuPower,
        atmosphericPressure: latestReading.atmosphericPressure,
        elevation: latestReading.elevation,
        weatherTemp: latestReading.weatherTemp,
        weatherHumidity: latestReading.weatherHumidity,
        dewPoint: latestReading.dewPoint,
      },
      recommendations,
      performanceCalcs: {
        nominalCapacityTons: tons,
        nominalCapacityBtu: btu,
        normalizedCapacityTons: normalizedTons,
        normalizedCapacityBtu: normalizedBtu,
        sensibleCapacity,
        sensibleHeatRatio,
        dehumidification,
        tempSplitTarget,
        tempSplitActual,
        totalPower: totalPower ? Math.round(totalPower) : null,
        eer: totalPower && totalPower > 0 ? Math.round((btu / totalPower) * 10) / 10 : null,
        approxSeer: totalPower && totalPower > 0 ? Math.round((btu / totalPower) * 1.12 * 10) / 10 : null,
        fanEfficacy,
        filterFaceVelocity,
      },
    });

    res.status(201).json(report);
  });

  app.get("/api/reports/:id/pdf", async (req, res) => {
    const report = await storage.getReport(req.params.id);
    if (!report) return res.status(404).json({ message: "Report not found" });

    const session = await storage.getSession(report.sessionId);
    const rs = (report.readingsSummary as any) || {};
    const pc = (report.performanceCalcs as any) || {};
    const diagnosticData = (report.diagnosticData as any[]) || [];
    const recommendations = (report.recommendations as string[]) || [];

    const { jsPDF } = await import("jspdf");
    const doc = new jsPDF({ orientation: "portrait", unit: "pt", format: "letter" });
    const pw = doc.internal.pageSize.getWidth();
    const ph = doc.internal.pageSize.getHeight();
    const marginL = 40;
    const marginR = 40;
    const contentW = pw - marginL - marginR;
    let y = 40;

    const checkPage = (needed: number) => {
      if (y + needed > ph - 50) {
        doc.addPage();
        y = 40;
      }
    };

    const fmt = (v: any) => v != null && v !== "" ? String(v) : "--";

    const drawSectionHeader = (title: string) => {
      checkPage(30);
      doc.setFillColor(30, 64, 120);
      doc.rect(marginL, y, contentW, 20, "F");
      doc.setFont("helvetica", "bold");
      doc.setFontSize(10);
      doc.setTextColor(255, 255, 255);
      doc.text(title, marginL + 8, y + 14);
      y += 26;
      doc.setTextColor(0, 0, 0);
    };

    const drawDataRow = (label: string, value: string, indent = 0) => {
      checkPage(14);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8.5);
      doc.setTextColor(80, 80, 80);
      doc.text(label, marginL + 8 + indent, y);
      doc.setTextColor(0, 0, 0);
      doc.setFont("helvetica", "bold");
      doc.text(value, marginL + contentW - 8, y, { align: "right" });
      y += 13;
    };

    const drawSubHeader = (title: string) => {
      checkPage(18);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(8);
      doc.setTextColor(100, 100, 100);
      doc.text(title.toUpperCase(), marginL + 8, y);
      y += 12;
      doc.setTextColor(0, 0, 0);
    };

    const drawSeparator = () => {
      checkPage(8);
      doc.setDrawColor(200, 200, 200);
      doc.setLineWidth(0.5);
      doc.line(marginL + 8, y, marginL + contentW - 8, y);
      y += 6;
    };

    doc.setFont("helvetica", "bold");
    doc.setFontSize(16);
    doc.setTextColor(30, 64, 120);
    doc.text("HVAC Pro Diagnostic Report", marginL, y + 5);
    y += 10;
    doc.setFontSize(9);
    doc.setTextColor(100, 100, 100);
    doc.setFont("helvetica", "normal");
    doc.text(report.title, marginL, y + 10);
    y += 14;
    doc.text(new Date(report.createdAt).toLocaleString(), marginL, y + 4);
    y += 16;

    doc.setDrawColor(30, 64, 120);
    doc.setLineWidth(2);
    doc.line(marginL, y, marginL + contentW, y);
    y += 12;

    if (session) {
      const infoItems: [string, string][] = [];
      if (session.customerName) infoItems.push(["Customer", session.customerName]);
      if (session.customerAddress) infoItems.push(["Address", session.customerAddress]);
      if (session.technicianName) infoItems.push(["Technician", session.technicianName]);
      if (session.equipmentInfo) infoItems.push(["Equipment", session.equipmentInfo]);
      if (infoItems.length > 0) {
        for (const [lbl, val] of infoItems) {
          drawDataRow(lbl + ":", val);
        }
        y += 4;
      }
    }

    if (session?.customerAddress) {
      try {
        const apiKey = process.env.GOOGLE_MAPS_API_KEY;
        if (apiKey) {
          const geocodeUrl = `https://maps.googleapis.com/maps/api/geocode/json?address=${encodeURIComponent(session.customerAddress)}&key=${apiKey}`;
          const geoRes = await fetch(geocodeUrl);
          const geoData = await geoRes.json() as any;
          if (geoData.results && geoData.results.length > 0) {
            const { lat, lng } = geoData.results[0].geometry.location;
            const mapUrl = `https://maps.googleapis.com/maps/api/staticmap?center=${lat},${lng}&zoom=19&size=520x200&scale=1&maptype=satellite&format=jpg&key=${apiKey}`;
            const mapRes = await fetch(mapUrl);
            const mapBuffer = await mapRes.arrayBuffer();
            const mapBase64 = Buffer.from(mapBuffer).toString("base64");
            const mapImgData = `data:image/jpeg;base64,${mapBase64}`;

            drawSectionHeader("Job Site Location");
            const mapW = contentW;
            const mapH = (mapW / 520) * 200;
            checkPage(mapH + 20);
            doc.addImage(mapImgData, "JPEG", marginL, y, mapW, mapH);

            try {
              const logoPath = path.join(process.cwd(), "client", "public", "aba-logo-small.png");
              const logoBuffer = fs.readFileSync(logoPath);
              const logoBase64 = `data:image/png;base64,${logoBuffer.toString("base64")}`;
              const logoSize = 30;
              const logoCx = marginL + (mapW / 2) - (logoSize / 2);
              const logoCy = y + (mapH / 2) - (logoSize / 2);
              doc.addImage(logoBase64, "PNG", logoCx, logoCy, logoSize, logoSize);
            } catch (_logoErr) {}

            y += mapH + 4;
            doc.setFont("helvetica", "normal");
            doc.setFontSize(7);
            doc.setTextColor(100, 100, 100);
            doc.text(session.customerAddress, marginL + 8, y + 6);
            y += 16;
            doc.setTextColor(0, 0, 0);
          }
        }
      } catch (_e) {
      }
    }

    if (session && (session.outdoorUnitMake || session.indoorUnitMake)) {
      drawSectionHeader("Equipment Information");

      if (session.outdoorUnitMake) {
        drawSubHeader("Outdoor Unit");
        drawDataRow("Manufacturer:", session.outdoorUnitMake);
        if (session.outdoorUnitModel) drawDataRow("Model:", session.outdoorUnitModel);
        if (session.outdoorUnitSerial) drawDataRow("Serial:", session.outdoorUnitSerial);
        const oSpecs = session.outdoorUnitSpecs as any;
        if (oSpecs) {
          if (oSpecs.refrigerantType) drawDataRow("Refrigerant:", oSpecs.refrigerantType);
          if (oSpecs.tonnage) drawDataRow("Tonnage:", `${oSpecs.tonnage} Ton`);
          if (oSpecs.seerRating) drawDataRow("SEER:", oSpecs.seerRating);
          if (oSpecs.voltage) drawDataRow("Voltage:", oSpecs.voltage);
          if (oSpecs.minCircuitAmpacity) drawDataRow("MCA:", `${oSpecs.minCircuitAmpacity}A`);
          if (oSpecs.maxFuseSize) drawDataRow("Max Fuse/MOCP:", `${oSpecs.maxFuseSize}A`);
          if (oSpecs.rla) drawDataRow("RLA:", `${oSpecs.rla}A`);
          if (oSpecs.lra) drawDataRow("LRA:", `${oSpecs.lra}A`);
          if (oSpecs.yearManufactured) drawDataRow("Year Manufactured:", oSpecs.yearManufactured);
        }
        drawSeparator();
      }

      if (session.indoorUnitMake) {
        drawSubHeader("Indoor Unit");
        drawDataRow("Manufacturer:", session.indoorUnitMake);
        if (session.indoorUnitModel) drawDataRow("Model:", session.indoorUnitModel);
        if (session.indoorUnitSerial) drawDataRow("Serial:", session.indoorUnitSerial);
        const iSpecs = session.indoorUnitSpecs as any;
        if (iSpecs) {
          if (iSpecs.voltage) drawDataRow("Voltage:", iSpecs.voltage);
          if (iSpecs.rla) drawDataRow("RLA:", `${iSpecs.rla}A`);
          if (iSpecs.lra) drawDataRow("LRA:", `${iSpecs.lra}A`);
          if (iSpecs.yearManufactured) drawDataRow("Year Manufactured:", iSpecs.yearManufactured);
        }
        drawSeparator();
      }
    }

    const colW = (contentW - 12) / 3;
    const colStarts = [marginL, marginL + colW + 6, marginL + colW * 2 + 12];

    const drawThreeColumns = (cols: { title: string; rows: [string, string][] }[]) => {
      const maxRows = Math.max(...cols.map(c => c.rows.length));
      const headerH = 22;
      const rowH = 13;
      const neededH = headerH + maxRows * rowH + 10;
      checkPage(neededH);

      for (let ci = 0; ci < cols.length; ci++) {
        const cx = colStarts[ci];
        doc.setFillColor(30, 64, 120);
        doc.rect(cx, y, colW, 18, "F");
        doc.setFont("helvetica", "bold");
        doc.setFontSize(8);
        doc.setTextColor(255, 255, 255);
        doc.text(cols[ci].title, cx + 6, y + 12);
      }
      doc.setTextColor(0, 0, 0);
      let ry = y + headerH;

      for (let ri = 0; ri < maxRows; ri++) {
        if (ri % 2 === 0) {
          for (let ci = 0; ci < cols.length; ci++) {
            doc.setFillColor(245, 247, 250);
            doc.rect(colStarts[ci], ry - 9, colW, rowH, "F");
          }
        }
        for (let ci = 0; ci < cols.length; ci++) {
          const col = cols[ci];
          if (ri < col.rows.length) {
            const [lbl, val] = col.rows[ri];
            doc.setFont("helvetica", "normal");
            doc.setFontSize(7.5);
            doc.setTextColor(80, 80, 80);
            doc.text(lbl, colStarts[ci] + 4, ry);
            doc.setTextColor(0, 0, 0);
            doc.setFont("helvetica", "bold");
            doc.text(val, colStarts[ci] + colW - 4, ry, { align: "right" });
          }
        }
        ry += rowH;
      }
      y = ry + 6;
    };

    drawThreeColumns([
      {
        title: "Outdoor Measurements",
        rows: [
          ["Low Pressure (PSIG/°F)", rs.lowPressure != null ? `${fmt(rs.lowPressure)} / ${fmt(rs.lowSatTemp)}` : "--"],
          ["High Pressure (PSIG/°F)", rs.highPressure != null ? `${fmt(rs.highPressure)} / ${fmt(rs.highSatTemp)}` : "--"],
          ["Suction Line Temp (°F)", fmt(rs.suctionLineTemp)],
          ["Liquid Line Temp (°F)", fmt(rs.liquidLineTemp)],
          ["Discharge Line Temp (°F)", fmt(rs.dischargeLineTemp)],
          ["Outdoor Air Temp (°F)", fmt(rs.outdoorAirTemp)],
          ["Superheat Target (°F)", fmt(rs.superheatTarget)],
          ["Superheat (°F)", fmt(rs.superheat)],
          ["Subcooling Target (°F)", fmt(rs.subcoolingTarget)],
          ["Subcooling (°F)", fmt(rs.subcooling)],
          ["Compression Ratio", fmt(rs.compressionRatio)],
          ["Condenser Voltage", fmt(rs.condenserVoltage)],
          ["Condenser Amperage", fmt(rs.condenserAmperage)],
          ["Condenser Power Factor", fmt(rs.condenserPowerFactor)],
          ["Condenser Power (W)", fmt(rs.condenserPower)],
        ],
      },
      {
        title: "Indoor Measurements",
        rows: (() => {
          const _a = 17.27, _b = 237.7;
          const _calcWB = (tF: number, rh: number) => {
            const tC = (tF - 32) * 5 / 9;
            const tw = tC * Math.atan(0.151977 * Math.sqrt(rh + 8.313659)) + Math.atan(tC + rh) - Math.atan(rh - 1.676331) + 0.00391838 * Math.pow(rh, 1.5) * Math.atan(0.023101 * rh) - 4.686035;
            return Math.round((tw * 9 / 5 + 32) * 10) / 10;
          };
          const _calcDP = (tF: number, rh: number) => {
            const tC = (tF - 32) * 5 / 9;
            const alpha = (_a * tC) / (_b + tC) + Math.log(rh / 100);
            return Math.round(((_b * alpha) / (_a - alpha) * 9 / 5 + 32) * 10) / 10;
          };
          const _calcEnthalpy = (tF: number, rh: number) => {
            const tC = (tF - 32) * 5 / 9;
            const pSat = 610.78 * Math.exp((17.27 * tC) / (tC + 237.3));
            const pV = (rh / 100) * pSat;
            const W = 0.622 * pV / (101325 - pV);
            const h = 0.240 * tF + W * (1061 + 0.444 * tF);
            return Math.round(h * 10) / 10;
          };
          const _calcHR = (tF: number, rh: number) => {
            const tC = (tF - 32) * 5 / 9;
            const pSat = 610.78 * Math.exp((17.27 * tC) / (tC + 237.3));
            const pV = (rh / 100) * pSat;
            return 0.622 * pV / (101325 - pV);
          };
          const _calcSpecVol = (tF: number, rh: number) => {
            const tC = (tF - 32) * 5 / 9;
            const pSat = 610.78 * Math.exp((17.27 * tC) / (tC + 237.3));
            const pV = (rh / 100) * pSat;
            const W = 0.622 * pV / (101325 - pV);
            const v = (287.058 * (tC + 273.15) * (1 + 1.6078 * W)) / 101325;
            return Math.round(v * 35.3147 * 100) / 100;
          };

          const rWB = (rs.returnTemp != null && rs.returnRh != null) ? _calcWB(rs.returnTemp, rs.returnRh) : null;
          const rDP = (rs.returnTemp != null && rs.returnRh != null) ? _calcDP(rs.returnTemp, rs.returnRh) : null;
          const rEnthalpy = (rs.returnTemp != null && rs.returnRh != null) ? _calcEnthalpy(rs.returnTemp, rs.returnRh) : null;
          const rHR = (rs.returnTemp != null && rs.returnRh != null) ? _calcHR(rs.returnTemp, rs.returnRh) : null;
          const rGrains = rHR != null ? Math.round(rHR * 7000 * 10) / 10 : null;
          const rHRdisplay = rHR != null ? Math.round(rHR * 1000 * 100) / 100 : null;
          const rSpecVol = (rs.returnTemp != null && rs.returnRh != null) ? _calcSpecVol(rs.returnTemp, rs.returnRh) : null;
          const sWB = (rs.supplyTemp != null && rs.supplyRh != null) ? _calcWB(rs.supplyTemp, rs.supplyRh) : null;
          const sDP = (rs.supplyTemp != null && rs.supplyRh != null) ? _calcDP(rs.supplyTemp, rs.supplyRh) : null;
          const sEnthalpy = (rs.supplyTemp != null && rs.supplyRh != null) ? _calcEnthalpy(rs.supplyTemp, rs.supplyRh) : null;
          const sHR = (rs.supplyTemp != null && rs.supplyRh != null) ? _calcHR(rs.supplyTemp, rs.supplyRh) : null;
          const sGrains = sHR != null ? Math.round(sHR * 7000 * 10) / 10 : null;
          const sHRdisplay = sHR != null ? Math.round(sHR * 1000 * 100) / 100 : null;
          const sSpecVol = (rs.supplyTemp != null && rs.supplyRh != null) ? _calcSpecVol(rs.supplyTemp, rs.supplyRh) : null;
          const enthalpyDiff = (rEnthalpy != null && sEnthalpy != null) ? Math.round((rEnthalpy - sEnthalpy) * 10) / 10 : null;
          const grainsDiff = (rGrains != null && sGrains != null) ? Math.round((rGrains - sGrains) * 10) / 10 : null;
          const airflow = rs.airflowEstimated;
          const sensibleBtu = (rs.returnTemp != null && rs.supplyTemp != null && airflow != null) ? Math.round(1.08 * airflow * (rs.returnTemp - rs.supplyTemp)) : null;
          const totalBtu = (rEnthalpy != null && sEnthalpy != null && airflow != null) ? Math.round(4.5 * airflow * (rEnthalpy - sEnthalpy)) : null;
          const latentBtu = (totalBtu != null && sensibleBtu != null) ? totalBtu - sensibleBtu : null;
          const shrCalc = (totalBtu != null && sensibleBtu != null && totalBtu > 0) ? Math.round((sensibleBtu / totalBtu) * 100) / 100 : null;

          const rows: [string, string][] = [
            ["Return Temp (°F)", fmt(rs.returnTemp)],
            ["Return %RH", fmt(rs.returnRh)],
            ["Return Wet Bulb (°F)", String(rs.returnWetBulb ?? rWB ?? "--")],
            ["Return Dew Point (°F)", String(rDP ?? rs.dewPoint ?? "--")],
            ["Return Enthalpy (Btu/lb)", rEnthalpy != null ? String(rEnthalpy) : "--"],
            ["Return Grains (gr/lb)", rGrains != null ? String(rGrains) : "--"],
            ["Return Humidity Ratio (g/kg)", rHRdisplay != null ? String(rHRdisplay) : "--"],
            ["Return Specific Vol (ft³/lb)", rSpecVol != null ? String(rSpecVol) : "--"],
            ["Supply Temp (°F)", fmt(rs.supplyTemp)],
            ["Supply %RH", fmt(rs.supplyRh)],
            ["Supply Wet Bulb (°F)", String(rs.supplyWetBulb ?? sWB ?? "--")],
            ["Supply Dew Point (°F)", sDP != null ? String(sDP) : "--"],
            ["Supply Enthalpy (Btu/lb)", sEnthalpy != null ? String(sEnthalpy) : "--"],
            ["Supply Grains (gr/lb)", sGrains != null ? String(sGrains) : "--"],
            ["Supply Humidity Ratio (g/kg)", sHRdisplay != null ? String(sHRdisplay) : "--"],
            ["Supply Specific Vol (ft³/lb)", sSpecVol != null ? String(sSpecVol) : "--"],
            ["Enthalpy Diff (Btu/lb)", enthalpyDiff != null ? String(enthalpyDiff) : "--"],
            ["Grains Removed (gr/lb)", grainsDiff != null ? String(grainsDiff) : "--"],
            ["Sensible Capacity (Btu/h)", sensibleBtu != null ? sensibleBtu.toLocaleString() : "--"],
            ["Latent Capacity (Btu/h)", latentBtu != null ? latentBtu.toLocaleString() : "--"],
            ["Total Capacity (Btu/h)", totalBtu != null ? totalBtu.toLocaleString() : "--"],
            ["Sensible Heat Ratio", shrCalc != null ? String(shrCalc) : "--"],
            ["Airflow, Estimated (SCFM)", airflow != null ? airflow.toLocaleString() : "--"],
            ["Total Ext. Static Pres (inH2O)", fmt(rs.totalExternalStaticPressure)],
            ["AHU Voltage", fmt(rs.ahuVoltage)],
            ["AHU Amperage", fmt(rs.ahuAmperage)],
            ["AHU Power Factor", fmt(rs.ahuPowerFactor)],
            ["AHU Power (W)", fmt(rs.ahuPower)],
          ];
          return rows;
        })(),
      },
      {
        title: "System Profile & Weather Data",
        rows: [
          ...(session ? [
            ["System Type", session.systemType] as [string, string],
            ["Nominal Tonnage", fmt(session.nominalTonnage)] as [string, string],
            ["Refrigerant", session.refrigerantType] as [string, string],
            ["Nom. Airflow (SCFM/Ton)", fmt(session.nominalAirflow ?? 400)] as [string, string],
            ["SEER", fmt(session.seerRating)] as [string, string],
            ["Metering Device", fmt(session.meteringDevice)] as [string, string],
          ] : []),
          ["Atmospheric Pressure (PSIA)", fmt(rs.atmosphericPressure)],
          ["Elevation (ft)", fmt(rs.elevation)],
          ["Temperature (°F)", fmt(rs.weatherTemp)],
          ["Humidity (%)", fmt(rs.weatherHumidity)],
          ["Dew Point (°F)", fmt(rs.dewPoint)],
        ],
      },
    ]);

    drawThreeColumns([
      {
        title: "Capacity Calculations",
        rows: [
          ["Nominal", pc.nominalCapacityTons ? `${pc.nominalCapacityTons} Tons / ${pc.nominalCapacityBtu?.toLocaleString()} Btu/h` : "--"],
          ["Normalized", pc.normalizedCapacityTons ? `${pc.normalizedCapacityTons} Tons / ${pc.normalizedCapacityBtu?.toLocaleString()} Btu/h` : "--"],
          ["Sensible", pc.sensibleCapacity ? `${pc.sensibleCapacity.toLocaleString()} Btu/h` : "--"],
          ["Sensible Heat Ratio", fmt(pc.sensibleHeatRatio)],
        ],
      },
      {
        title: "Air-side Performance",
        rows: [
          ["Temp Split Target", pc.tempSplitTarget ? `${pc.tempSplitTarget}°F` : "--"],
          ["Temp Split", pc.tempSplitActual ? `${pc.tempSplitActual}°F` : "--"],
          ["Dehumidification", fmt(pc.dehumidification)],
        ],
      },
      {
        title: "System Efficiency",
        rows: [
          ["Fan Efficacy", fmt(pc.fanEfficacy)],
          ["Total Power", pc.totalPower ? `${pc.totalPower} W` : "--"],
          ["EER", fmt(pc.eer)],
          ["~SEER", fmt(pc.approxSeer)],
          ["Fltr. Face Velocity", pc.filterFaceVelocity ? `${pc.filterFaceVelocity} FPM` : "--"],
        ],
      },
    ]);

    if (diagnosticData.length > 0) {
      const overallStatus = diagnosticData.some((d: any) => d.status === "fail") ? "FAIL"
        : diagnosticData.some((d: any) => d.status === "warning") ? "WARNING" : "PASS";

      checkPage(30);
      doc.setFillColor(248, 249, 252);
      doc.roundedRect(marginL, y, contentW, 24, 4, 4, "F");
      doc.setDrawColor(220, 225, 235);
      doc.setLineWidth(0.5);
      doc.roundedRect(marginL, y, contentW, 24, 4, 4, "S");

      doc.setFont("helvetica", "bold");
      doc.setFontSize(11);
      doc.setTextColor(30, 30, 40);
      doc.text("SYSTEM DIAGNOSIS", marginL + 12, y + 16);

      const statusBg: [number, number, number] = overallStatus === "PASS" ? [220, 252, 231]
        : overallStatus === "WARNING" ? [254, 243, 199] : [254, 226, 226];
      const statusFg: [number, number, number] = overallStatus === "PASS" ? [22, 101, 52]
        : overallStatus === "WARNING" ? [133, 100, 4] : [153, 27, 27];
      const statusBadgeW = doc.getTextWidth(overallStatus) + 24;
      const statusBadgeX = marginL + contentW - 12 - statusBadgeW;

      doc.setFillColor(...statusBg);
      doc.roundedRect(statusBadgeX, y + 5, statusBadgeW, 14, 7, 7, "F");

      const circleR = 3.5;
      const circleX = statusBadgeX + 10;
      const circleY = y + 12;
      doc.setFillColor(...statusFg);
      doc.circle(circleX, circleY, circleR, "F");
      if (overallStatus === "PASS") {
        doc.setDrawColor(255, 255, 255);
        doc.setLineWidth(1.2);
        doc.line(circleX - 1.5, circleY, circleX - 0.3, circleY + 1.5);
        doc.line(circleX - 0.3, circleY + 1.5, circleX + 2, circleY - 1.2);
      } else if (overallStatus === "FAIL") {
        doc.setDrawColor(255, 255, 255);
        doc.setLineWidth(1.2);
        doc.line(circleX - 1.5, circleY - 1.5, circleX + 1.5, circleY + 1.5);
        doc.line(circleX + 1.5, circleY - 1.5, circleX - 1.5, circleY + 1.5);
      } else {
        doc.setDrawColor(255, 255, 255);
        doc.setLineWidth(1.2);
        doc.line(circleX, circleY - 2, circleX, circleY + 0.5);
        doc.circle(circleX, circleY + 2, 0.5, "F");
      }

      doc.setFont("helvetica", "bold");
      doc.setFontSize(7.5);
      doc.setTextColor(...statusFg);
      doc.text(overallStatus, circleX + 6, y + 15.5);

      y += 32;

      const failItems = diagnosticData.filter((d: any) => d.status === "fail");
      const warnItems = diagnosticData.filter((d: any) => d.status === "warning");
      const passItems = diagnosticData.filter((d: any) => d.status === "pass");
      const infoItems = diagnosticData.filter((d: any) => d.status === "info");
      const orderedItems = [...failItems, ...warnItems, ...passItems, ...infoItems];

      for (const d of orderedItems) {
        const hasMessage = d.message && d.status !== "pass" && d.status !== "info";
        const itemH = hasMessage ? 28 : 18;
        checkPage(itemH);

        if (d.status === "fail") {
          doc.setFillColor(254, 242, 242);
          doc.roundedRect(marginL + 4, y - 6, contentW - 8, itemH, 3, 3, "F");
        } else if (d.status === "warning") {
          doc.setFillColor(255, 251, 235);
          doc.roundedRect(marginL + 4, y - 6, contentW - 8, itemH, 3, 3, "F");
        }

        const dotColor: [number, number, number] = d.status === "fail" ? [239, 68, 68]
          : d.status === "warning" ? [245, 158, 11]
          : d.status === "pass" ? [34, 197, 94]
          : [148, 163, 184];
        doc.setFillColor(...dotColor);
        doc.circle(marginL + 16, y, 4, "F");

        if (d.status === "pass") {
          doc.setDrawColor(255, 255, 255);
          doc.setLineWidth(1);
          doc.line(marginL + 14.5, y, marginL + 15.7, y + 1.2);
          doc.line(marginL + 15.7, y + 1.2, marginL + 17.5, y - 1);
        } else if (d.status === "fail") {
          doc.setDrawColor(255, 255, 255);
          doc.setLineWidth(1);
          doc.line(marginL + 14.5, y - 1.5, marginL + 17.5, y + 1.5);
          doc.line(marginL + 17.5, y - 1.5, marginL + 14.5, y + 1.5);
        } else if (d.status === "warning") {
          doc.setDrawColor(255, 255, 255);
          doc.setLineWidth(1);
          doc.line(marginL + 16, y - 2, marginL + 16, y + 0.3);
          doc.setFillColor(255, 255, 255);
          doc.circle(marginL + 16, y + 1.5, 0.6, "F");
        }

        const valStr = d.value != null ? `${d.parameter}: ${d.value} ${d.unit || ""}`.trim() : d.parameter;
        doc.setFont("helvetica", "bold");
        doc.setFontSize(8.5);
        doc.setTextColor(30, 30, 40);
        doc.text(valStr, marginL + 26, y + 3);

        if (hasMessage) {
          doc.setFont("helvetica", "normal");
          doc.setFontSize(7);
          doc.setTextColor(100, 100, 110);
          const msgLines = doc.splitTextToSize(d.message, contentW - 48);
          doc.text(msgLines[0], marginL + 26, y + 14);
        }

        y += itemH + 2;
      }
      y += 4;
    }

    if (recommendations.length > 0) {
      checkPage(30);
      doc.setFillColor(248, 249, 252);
      doc.roundedRect(marginL, y, contentW, 22, 4, 4, "F");
      doc.setDrawColor(220, 225, 235);
      doc.setLineWidth(0.5);
      doc.roundedRect(marginL, y, contentW, 22, 4, 4, "S");
      doc.setFont("helvetica", "bold");
      doc.setFontSize(11);
      doc.setTextColor(30, 30, 40);
      doc.text("RECOMMENDATIONS", marginL + 12, y + 15);
      y += 30;

      const recChecks = generateRecommendations(diagnosticData);
      const fullRecs: { priority: string; title: string; detail: string; rootCause: string }[] = [];

      for (const rec of recommendations) {
        let priority = "medium";
        let title = "";
        let rootCause = "";

        if (rec.includes("CRITICAL:") || rec.includes("IMMEDIATE ACTION")) priority = "critical";
        else if (rec.includes("risk of") || rec.includes("classic indicator") || rec.includes("dangerously")) priority = "critical";
        else if (rec.includes("exceeds") || rec.includes("above") || rec.includes("below target")) priority = "high";
        else if (rec.includes("All measured parameters")) priority = "low";

        const firstSentence = rec.split(". ")[0] || rec;
        if (rec.includes("superheat") && rec.includes("subcooling") && rec.includes("undercharged")) {
          title = "System Undercharged";
          rootCause = "Insufficient refrigerant reduces evaporator flooding and liquid in the condenser.";
        } else if (rec.includes("superheat") && rec.includes("subcooling") && (rec.includes("overcharged") || rec.includes("excessive"))) {
          title = "System Overcharged";
          rootCause = "Excess refrigerant floods the evaporator and backs up liquid in the condenser.";
        } else if (rec.includes("airflow") && rec.includes("evaporator") && rec.includes("superheat")) {
          title = "Low Evaporator Airflow Causing High Superheat";
          rootCause = "Reduced airflow means less heat transfer to the refrigerant.";
        } else if (rec.includes("Superheat") && rec.includes("above")) {
          title = "Elevated Superheat";
          rootCause = "Insufficient refrigerant flow through the metering device.";
        } else if (rec.includes("Superheat") && rec.includes("risk")) {
          title = "Low Superheat - Compressor Flood Risk";
          rootCause = "Metering device overfeeding or excessive airflow.";
        } else if (rec.includes("Subcooling") && rec.includes("exceeds")) {
          title = "High Subcooling - Possible Restriction";
          rootCause = "Liquid refrigerant backed up in condenser from restriction or excess charge.";
        } else if (rec.includes("Subcooling") && rec.includes("below")) {
          title = "Low Subcooling - Condenser Issue";
          rootCause = "Insufficient heat rejection at the condenser.";
        } else if (rec.includes("Compression ratio")) {
          title = "Excessive Compression Ratio";
          rootCause = "Large pressure differential from poor heat rejection or low suction pressure.";
        } else if (rec.includes("Discharge") && rec.includes("temperature")) {
          title = "High Discharge Temperature";
          rootCause = "Heat of compression exceeds condenser's rejection capacity.";
        } else if (rec.includes("Temperature split") && rec.includes("exceeds")) {
          title = "Temperature Split Too High";
          rootCause = "Low airflow causes excessive temperature drop across the coil.";
        } else if (rec.includes("Temperature split") && rec.includes("below")) {
          title = "Temperature Split Too Low";
          rootCause = "System not removing enough heat from the air.";
        } else if (rec.includes("static pressure") && rec.includes("exceeds")) {
          title = "High Static Pressure";
          rootCause = "Airflow restriction in the duct system.";
        } else if (rec.includes("static pressure") && rec.includes("low")) {
          title = "Very Low Static Pressure - Possible Duct Leak";
          rootCause = "Air escaping the duct system before reaching conditioned space.";
        } else if (rec.includes("Condenser voltage")) {
          title = "Condenser Voltage Issue";
          rootCause = "Voltage supply irregularity affecting condenser equipment.";
        } else if (rec.includes("Air handler voltage") || rec.includes("AHU")) {
          title = "AHU Voltage Issue";
          rootCause = "Voltage irregularity at the air handler affecting motor performance.";
        } else if (rec.includes("airflow") && rec.includes("350-400")) {
          title = "Low System Airflow";
          rootCause = "Insufficient airflow for proper heat exchange.";
        } else if (rec.includes("compressor") && rec.includes("severe stress")) {
          title = "Compressor Under Severe Stress";
          rootCause = "Multiple system failures compounding on compressor.";
        } else if (rec.includes("airflow restriction") && rec.includes("primary issue")) {
          title = "Airflow Restriction - Root Cause";
          rootCause = "Restricted airflow cascading into charge symptoms.";
        } else if (rec.includes("All measured parameters")) {
          title = "System Operating Normally";
          rootCause = "No issues detected.";
        } else {
          title = firstSentence.length > 50 ? firstSentence.substring(0, 50) + "..." : firstSentence;
          rootCause = "";
        }

        fullRecs.push({ priority, title, detail: rec, rootCause });
      }

      const priorityOrder: Record<string, number> = { critical: 0, high: 1, medium: 2, low: 3 };
      fullRecs.sort((a, b) => (priorityOrder[a.priority] ?? 2) - (priorityOrder[b.priority] ?? 2));

      for (const rec of fullRecs) {
        const detailLines = doc.splitTextToSize(rec.detail, contentW - 30);
        const rootLines = rec.rootCause ? doc.splitTextToSize("Root cause: " + rec.rootCause, contentW - 30) : [];
        const blockH = 18 + detailLines.length * 10 + (rootLines.length > 0 ? rootLines.length * 9 + 4 : 0) + 8;
        checkPage(blockH);

        const cardBg: [number, number, number] = rec.priority === "critical" ? [254, 242, 242]
          : rec.priority === "high" ? [255, 251, 235]
          : rec.priority === "low" ? [240, 253, 244]
          : [241, 245, 249];
        doc.setFillColor(...cardBg);
        doc.roundedRect(marginL + 4, y - 4, contentW - 8, blockH, 4, 4, "F");

        const pBadgeBg: [number, number, number] = rec.priority === "critical" ? [220, 38, 38]
          : rec.priority === "high" ? [217, 119, 6]
          : rec.priority === "low" ? [22, 163, 74]
          : [59, 130, 246];
        const pLabel = rec.priority.toUpperCase();
        doc.setFont("helvetica", "bold");
        doc.setFontSize(6);
        const pBadgeW = doc.getTextWidth(pLabel) + 8;
        doc.setFillColor(...pBadgeBg);
        doc.roundedRect(marginL + 12, y, pBadgeW, 10, 3, 3, "F");
        doc.setTextColor(255, 255, 255);
        doc.text(pLabel, marginL + 12 + pBadgeW / 2, y + 7, { align: "center" });

        doc.setFont("helvetica", "bold");
        doc.setFontSize(8.5);
        doc.setTextColor(30, 30, 40);
        doc.text(rec.title, marginL + 12 + pBadgeW + 6, y + 7);

        let dy = y + 18;
        doc.setFont("helvetica", "normal");
        doc.setFontSize(7.5);
        doc.setTextColor(55, 65, 81);
        for (const line of detailLines) {
          doc.text(line, marginL + 12, dy);
          dy += 10;
        }

        if (rootLines.length > 0) {
          dy += 2;
          doc.setFont("helvetica", "italic");
          doc.setFontSize(7);
          doc.setTextColor(107, 114, 128);
          for (const line of rootLines) {
            doc.text(line, marginL + 12, dy);
            dy += 9;
          }
        }

        y += blockH + 4;
      }
    }

    const allReadings = await storage.getReadingsBySession(report.sessionId);
    if (allReadings.length >= 1) {
      checkPage(80);
      y += 6;
      doc.setFont("helvetica", "bold");
      doc.setFontSize(11);
      doc.setTextColor(0, 0, 0);
      doc.text("READING HISTORY", marginL, y);
      y += 4;
      doc.setDrawColor(59, 130, 246);
      doc.setLineWidth(1.5);
      doc.line(marginL, y, marginL + contentW, y);
      y += 10;

      doc.setFontSize(6);
      doc.setTextColor(100, 100, 100);
      doc.text(`${allReadings.length} ${allReadings.length === 1 ? "reading" : "readings"} recorded for this location${allReadings.length > 1 ? " — showing trends over time" : ""}`, marginL, y);
      y += 12;

      const hxCols = [
        { label: "Date & Time", w: 95 },
        { label: "Low P", w: 40 },
        { label: "High P", w: 40 },
        { label: "SH", w: 32 },
        { label: "SC", w: 32 },
        { label: "Return", w: 42 },
        { label: "Supply", w: 42 },
        { label: "Split", w: 36 },
        { label: "RH%", w: 32 },
        { label: "Enthalpy", w: 45 },
      ];

      doc.setFillColor(31, 41, 55);
      doc.rect(marginL, y - 8, contentW, 14, "F");
      doc.setFont("helvetica", "bold");
      doc.setFontSize(6);
      doc.setTextColor(255, 255, 255);
      let hxX = marginL + 4;
      for (const col of hxCols) {
        doc.text(col.label, hxX, y);
        hxX += col.w;
      }
      y += 10;

      doc.setFont("helvetica", "normal");
      doc.setFontSize(6.5);

      for (let ri = 0; ri < allReadings.length; ri++) {
        checkPage(16);
        const r = allReadings[ri];
        const dt = new Date(r.timestamp);
        const months = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
        const hrs = dt.getHours();
        const ampm = hrs >= 12 ? "PM" : "AM";
        const h12 = hrs % 12 || 12;
        const dtLabel = `${months[dt.getMonth()]} ${dt.getDate()}, ${dt.getFullYear()} ${h12}:${String(dt.getMinutes()).padStart(2, "0")} ${ampm}`;

        if (ri % 2 === 0) {
          doc.setFillColor(245, 247, 250);
          doc.rect(marginL, y - 8, contentW, 13, "F");
        }

        const split = (r.returnTemp != null && r.supplyTemp != null) ? (r.returnTemp - r.supplyTemp).toFixed(1) : "--";
        let enthalpy = "--";
        if (r.returnTemp != null && r.returnRh != null) {
          const tC = (r.returnTemp - 32) * 5 / 9;
          const pSat = 610.78 * Math.exp((17.27 * tC) / (tC + 237.3));
          const pV = (r.returnRh / 100) * pSat;
          const W = 0.622 * pV / (101325 - pV);
          enthalpy = (0.240 * r.returnTemp + W * (1061 + 0.444 * r.returnTemp)).toFixed(1);
        }

        doc.setTextColor(0, 0, 0);
        hxX = marginL + 4;
        const hxVals = [
          dtLabel,
          fmt(r.lowPressure),
          fmt(r.highPressure),
          fmt(r.superheat),
          fmt(r.subcooling),
          fmt(r.returnTemp),
          fmt(r.supplyTemp),
          split,
          fmt(r.returnRh),
          enthalpy,
        ];
        for (let ci = 0; ci < hxCols.length; ci++) {
          doc.text(hxVals[ci], hxX, y);
          hxX += hxCols[ci].w;
        }
        y += 13;
      }

      y += 4;
    }

    checkPage(40);
    y += 10;
    doc.setDrawColor(180, 180, 180);
    doc.setLineWidth(0.5);
    doc.line(marginL, y, marginL + contentW, y);
    y += 12;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(6);
    doc.setTextColor(140, 140, 140);
    const disclaimer = "DISCLAIMER: THIS REPORT WAS PREPARED BY YOUR SERVICE TECHNICIAN WHO IS SOLELY RESPONSIBLE FOR ITS CONTENT. THIS REPORT IS PROVIDED \"AS-IS\" EXCLUDING ALL WARRANTIES EXPRESSED OR IMPLIED INCLUDING WITHOUT LIMITATION THE WARRANTY OF MERCHANTABILITY.";
    const discLines = doc.splitTextToSize(disclaimer, contentW - 16);
    for (const dl of discLines) {
      doc.text(dl, marginL + 8, y);
      y += 8;
    }

    const pdfBuffer = doc.output("arraybuffer");
    const fileName = `HVAC_Pro_Report_${new Date(report.createdAt).toISOString().slice(0, 10)}.pdf`;

    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="${fileName}"`);
    res.send(Buffer.from(pdfBuffer));
  });

  app.get("/api/sessions/:id/images", async (req, res) => {
    const images = await storage.getImagesBySession(req.params.id);
    const withoutData = images.map(img => ({
      id: img.id,
      sessionId: img.sessionId,
      fileName: img.fileName,
      fileType: img.fileType,
      source: img.source,
      label: img.label,
      createdAt: img.createdAt,
    }));
    res.json(withoutData);
  });

  app.get("/api/images/:id/data", async (req, res) => {
    const { sessionImages: siTable } = await import("@shared/schema");
    const { eq: eqOp } = await import("drizzle-orm");
    const { db: database } = await import("./db");
    const [img] = await database.select().from(siTable).where(eqOp(siTable.id, req.params.id));
    if (!img) return res.status(404).json({ message: "Image not found" });
    const buffer = Buffer.from(img.imageData, "base64");
    res.type(img.fileType === "png" ? "image/png" : "image/jpeg");
    res.send(buffer);
  });

  app.post("/api/sessions/:id/images", async (req, res) => {
    const session = await storage.getSession(req.params.id);
    if (!session) return res.status(404).json({ message: "Session not found" });
    const { fileName, fileType, imageData, source, label } = req.body;
    if (!fileName || !fileType || !imageData) {
      return res.status(400).json({ message: "Missing fileName, fileType, or imageData" });
    }
    const image = await storage.createImage({
      sessionId: req.params.id,
      fileName,
      fileType,
      imageData,
      source: source || "testo",
      label: label || null,
    });
    res.status(201).json({ id: image.id, fileName: image.fileName, createdAt: image.createdAt });
  });

  app.delete("/api/images/:id", async (req, res) => {
    await storage.deleteImage(req.params.id);
    res.status(204).send();
  });

  app.get("/api/testo/callback", (req, res) => {
    const json = req.query.json as string;
    if (!json) {
      res.status(400).json({ error: "Missing json parameter" });
      return;
    }
    res.redirect(`/readings?testo_json=${encodeURIComponent(json)}`);
  });

  app.get("/api/testo/live", async (req, res) => {
    const ip = req.query.ip as string;
    if (!ip || !/^\d{1,3}(\.\d{1,3}){3}$/.test(ip)) {
      res.status(400).json({ error: "Invalid IP address" });
      return;
    }
    const octets = ip.split(".").map(Number);
    const isPrivate =
      (octets[0] === 10) ||
      (octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31) ||
      (octets[0] === 192 && octets[1] === 168) ||
      (octets[0] === 127);
    if (!isPrivate) {
      res.status(403).json({ error: "Only private/local network IP addresses are allowed (192.168.x.x, 10.x.x.x, 172.16-31.x.x)" });
      return;
    }
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 5000);
      const response = await fetch(`http://${ip}:54000/api/data/live`, {
        signal: controller.signal,
      });
      clearTimeout(timeout);
      if (!response.ok) {
        res.status(502).json({ error: `Testo app returned ${response.status}` });
        return;
      }
      const data = await response.json();
      res.json(data);
    } catch (err: any) {
      if (err.name === "AbortError") {
        res.status(504).json({ error: "Connection timed out. Make sure the Testo Smart app is running and your phone is on the same network." });
      } else {
        res.status(502).json({ error: `Cannot reach Testo app: ${err.message}` });
      }
    }
  });

  app.get("/api/testo/discover", async (req, res) => {
    const subnet = req.query.subnet as string || "192.168.1";
    const parts = subnet.split(".");
    if (parts.length !== 3 || parts.some(p => isNaN(Number(p)))) {
      res.status(400).json({ error: "Invalid subnet. Use format like 192.168.1" });
      return;
    }
    const firstOctet = Number(parts[0]);
    const secondOctet = Number(parts[1]);
    const isPrivate =
      (firstOctet === 10) ||
      (firstOctet === 172 && secondOctet >= 16 && secondOctet <= 31) ||
      (firstOctet === 192 && secondOctet === 168);
    if (!isPrivate) {
      res.status(403).json({ error: "Only private subnets allowed" });
      return;
    }

    const results: { ip: string; devices: Record<string, any> }[] = [];
    const scanRange = Array.from({ length: 254 }, (_, i) => `${subnet}.${i + 1}`);
    const batchSize = 50;

    for (let i = 0; i < scanRange.length; i += batchSize) {
      const batch = scanRange.slice(i, i + batchSize);
      const promises = batch.map(async (ip) => {
        try {
          const controller = new AbortController();
          const timeout = setTimeout(() => controller.abort(), 1500);
          const response = await fetch(`http://${ip}:54000/api/data/live`, {
            signal: controller.signal,
          });
          clearTimeout(timeout);
          if (response.ok) {
            const data = await response.json();
            results.push({ ip, devices: data });
          }
        } catch {
        }
      });
      await Promise.all(promises);
    }

    res.json({ found: results });
  });

  app.get("/api/download/android-project", (_req, res) => {
    try {
      const androidDir = path.resolve(process.cwd(), "android");
      if (!fs.existsSync(androidDir)) {
        return res.status(404).json({ error: "Android project not found" });
      }
      const tarPath = "/tmp/hvac-pro-android-project.tar.gz";
      try { fs.unlinkSync(tarPath); } catch {}
      execSync(`tar czf ${tarPath} -C ${process.cwd()} android/ capacitor.config.ts`);
      res.setHeader("Content-Type", "application/octet-stream");
      res.setHeader("Content-Disposition", "attachment; filename=hvac-pro-android-project.tar.gz");
      res.setHeader("Content-Length", fs.statSync(tarPath).size.toString());
      const stream = fs.createReadStream(tarPath);
      stream.pipe(res);
      stream.on("end", () => { try { fs.unlinkSync(tarPath); } catch {} });
    } catch (e: any) {
      res.status(500).json({ error: "Failed to create download: " + e.message });
    }
  });

  app.get("/api/download/ios-project", (_req, res) => {
    try {
      const iosDir = path.resolve(process.cwd(), "ios");
      if (!fs.existsSync(iosDir)) {
        return res.status(404).json({ error: "iOS project not found" });
      }
      const tarPath = "/tmp/hvac-pro-ios-project.tar.gz";
      try { fs.unlinkSync(tarPath); } catch {}
      execSync(`tar czf ${tarPath} -C ${process.cwd()} ios/ capacitor.config.ts`);
      res.setHeader("Content-Type", "application/octet-stream");
      res.setHeader("Content-Disposition", "attachment; filename=hvac-pro-ios-project.tar.gz");
      res.setHeader("Content-Length", fs.statSync(tarPath).size.toString());
      const stream = fs.createReadStream(tarPath);
      stream.pipe(res);
      stream.on("end", () => { try { fs.unlinkSync(tarPath); } catch {} });
    } catch (e: any) {
      res.status(500).json({ error: "Failed to create download: " + e.message });
    }
  });

  app.get("/api/download/full-project", (_req, res) => {
    try {
      const cwd = process.cwd();
      const buildDir = path.resolve(cwd, "dist/public");
      if (!fs.existsSync(buildDir)) {
        try { execSync("npm run build", { cwd }); } catch {}
      }
      const tarPath = "/tmp/hvac-pro-full-project.tar.gz";
      try { fs.unlinkSync(tarPath); } catch {}
      const dirs = ["android/", "ios/", "capacitor.config.ts", "package.json", "package-lock.json", "client/", "server/", "shared/", "tsconfig.json", "vite.config.ts", "drizzle.config.ts", "theme.json"];
      if (fs.existsSync(path.resolve(cwd, "dist/public"))) dirs.push("dist/public/");
      if (fs.existsSync(path.resolve(cwd, "script"))) dirs.push("script/");
      const existing = dirs.filter(d => fs.existsSync(path.resolve(cwd, d)));
      execSync(`tar czf ${tarPath} -C ${cwd} ${existing.join(" ")}`);
      res.setHeader("Content-Type", "application/octet-stream");
      res.setHeader("Content-Disposition", "attachment; filename=hvac-pro-full-project.tar.gz");
      res.setHeader("Content-Length", fs.statSync(tarPath).size.toString());
      const stream = fs.createReadStream(tarPath);
      stream.pipe(res);
      stream.on("end", () => { try { fs.unlinkSync(tarPath); } catch {} });
    } catch (e: any) {
      res.status(500).json({ error: "Failed to create download: " + e.message });
    }
  });

  return httpServer;
}
