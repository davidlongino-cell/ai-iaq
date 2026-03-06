import type { Reading } from "@shared/schema";

export function calcDewPoint(tempF: number, rh: number): number {
  const tempC = (tempF - 32) * 5 / 9;
  const a = 17.27;
  const b = 237.7;
  const alpha = (a * tempC) / (b + tempC) + Math.log(rh / 100);
  const dewC = (b * alpha) / (a - alpha);
  return Math.round((dewC * 9 / 5 + 32) * 10) / 10;
}

export function calcWetBulb(tempF: number, rh: number): number {
  const tempC = (tempF - 32) * 5 / 9;
  let tw = tempC * Math.atan(0.151977 * Math.sqrt(rh + 8.313659))
    + Math.atan(tempC + rh)
    - Math.atan(rh - 1.676331)
    + 0.00391838 * Math.pow(rh, 1.5) * Math.atan(0.023101 * rh)
    - 4.686035;
  return Math.round((tw * 9 / 5 + 32) * 10) / 10;
}

export function calcEnthalpy(tempF: number, rh: number): number {
  const tempC = (tempF - 32) * 5 / 9;
  const pSat = 610.78 * Math.exp((17.27 * tempC) / (tempC + 237.3));
  const pV = (rh / 100) * pSat;
  const W = 0.622 * pV / (101325 - pV);
  const h = 1.006 * tempC + W * (2501 + 1.86 * tempC);
  const hBtu = h * 0.43;
  return Math.round(hBtu * 10) / 10;
}

export function calcHumidityRatio(tempF: number, rh: number): number {
  const tempC = (tempF - 32) * 5 / 9;
  const pSat = 610.78 * Math.exp((17.27 * tempC) / (tempC + 237.3));
  const pV = (rh / 100) * pSat;
  const W = 0.622 * pV / (101325 - pV);
  return Math.round(W * 10000) / 10000;
}

export function calcSpecificVolume(tempF: number, rh: number): number {
  const tempC = (tempF - 32) * 5 / 9;
  const pSat = 610.78 * Math.exp((17.27 * tempC) / (tempC + 237.3));
  const pV = (rh / 100) * pSat;
  const W = 0.622 * pV / (101325 - pV);
  const v = (287.058 * (tempC + 273.15) * (1 + 1.6078 * W)) / 101325;
  return Math.round(v * 35.3147 * 100) / 100;
}

export interface DiagnosticCheck {
  category: string;
  parameter: string;
  value: number | null;
  unit: string;
  status: "pass" | "warning" | "fail" | "info";
  targetMin: number | null;
  targetMax: number | null;
  message: string;
  severity: "info" | "warning" | "critical";
}

export interface PerformanceCalcs {
  nominalCapacityBtu: number | null;
  nominalCapacityTons: number | null;
  tempSplitTarget: number | null;
  tempSplitActual: number | null;
  fanEfficacy: number | null;
  totalPower: number | null;
  eer: number | null;
  approxSeer: number | null;
  sensibleHeatRatio: number | null;
  filterFaceVelocity: number | null;
}

const PT_TABLES: Record<string, { p: number; t: number }[]> = {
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

const REFRIGERANT_PT: Record<string, { satTempAtPressure: (psi: number) => number }> = {};
for (const [ref, table] of Object.entries(PT_TABLES)) {
  REFRIGERANT_PT[ref] = {
    satTempAtPressure: (psi: number) => interp(table, psi),
  };
}

function interp(table: { p: number; t: number }[], pressure: number): number {
  if (pressure <= table[0].p) return table[0].t;
  if (pressure >= table[table.length - 1].p) return table[table.length - 1].t;
  for (let i = 0; i < table.length - 1; i++) {
    if (pressure >= table[i].p && pressure <= table[i + 1].p) {
      const r = (pressure - table[i].p) / (table[i + 1].p - table[i].p);
      return table[i].t + r * (table[i + 1].t - table[i].t);
    }
  }
  return table[0].t;
}

export function getSatTemp(pressure: number, refrigerant: string): number | null {
  const props = REFRIGERANT_PT[refrigerant];
  if (!props) return null;
  return Math.round(props.satTempAtPressure(pressure) * 10) / 10;
}

export function calculateSuperheat(
  lowPressure: number,
  suctionLineTemp: number,
  refrigerant: string
): number | null {
  const satTemp = getSatTemp(lowPressure, refrigerant);
  if (satTemp === null) return null;
  return Math.round((suctionLineTemp - satTemp) * 10) / 10;
}

export function calculateSubcooling(
  highPressure: number,
  liquidLineTemp: number,
  refrigerant: string
): number | null {
  const satTemp = getSatTemp(highPressure, refrigerant);
  if (satTemp === null) return null;
  return Math.round((satTemp - liquidLineTemp) * 10) / 10;
}

export function calculateCompressionRatio(highPressure: number, lowPressure: number, atmosphericPressure: number = 14.696): number {
  const highAbsolute = highPressure + atmosphericPressure;
  const lowAbsolute = lowPressure + atmosphericPressure;
  if (lowAbsolute <= 0) return 0;
  return Math.round((highAbsolute / lowAbsolute) * 10) / 10;
}

export function calculateTempSplitTarget(
  returnTemp: number,
  returnRh: number | null,
  outdoorTemp: number
): number {
  const baseTarget = 20;
  const outdoorAdjust = (outdoorTemp - 80) * 0.1;
  const humidityAdjust = returnRh != null ? (returnRh - 50) * 0.05 : 0;
  return Math.round((baseTarget - outdoorAdjust + humidityAdjust) * 10) / 10;
}

export function calculateAirflow(
  nominalTonnage: number,
  cfmPerTon: number = 400
): number {
  return Math.round(nominalTonnage * cfmPerTon);
}

export function calculatePerformance(
  reading: Partial<Reading>,
  nominalTonnage: number | null,
  nominalAirflow: number | null
): PerformanceCalcs {
  const tons = nominalTonnage || 3;
  const btu = tons * 12000;
  const cfmPerTon = nominalAirflow || 400;

  let tempSplitTarget: number | null = null;
  let tempSplitActual: number | null = null;

  if (reading.returnTemp != null && reading.outdoorAirTemp != null) {
    tempSplitTarget = calculateTempSplitTarget(
      reading.returnTemp,
      reading.returnRh ?? null,
      reading.outdoorAirTemp
    );
  }
  if (reading.returnTemp != null && reading.supplyTemp != null) {
    tempSplitActual = Math.round((reading.returnTemp - reading.supplyTemp) * 10) / 10;
  }

  let totalPower: number | null = null;
  const condenserPower = reading.condenserPower ?? (
    reading.condenserVoltage && reading.condenserAmperage && reading.condenserPowerFactor
      ? reading.condenserVoltage * reading.condenserAmperage * reading.condenserPowerFactor
      : null
  );
  const ahuPower = reading.ahuPower ?? (
    reading.ahuVoltage && reading.ahuAmperage && reading.ahuPowerFactor
      ? reading.ahuVoltage * reading.ahuAmperage * reading.ahuPowerFactor
      : null
  );
  if (condenserPower != null || ahuPower != null) {
    totalPower = (condenserPower || 0) + (ahuPower || 0);
  }

  let eer: number | null = null;
  if (totalPower != null && totalPower > 0) {
    eer = Math.round((btu / totalPower) * 10) / 10;
  }

  return {
    nominalCapacityBtu: btu,
    nominalCapacityTons: tons,
    tempSplitTarget,
    tempSplitActual,
    fanEfficacy: null,
    totalPower: totalPower ? Math.round(totalPower) : null,
    eer,
    approxSeer: eer ? Math.round(eer * 1.12 * 10) / 10 : null,
    sensibleHeatRatio: null,
    filterFaceVelocity: null,
  };
}

export function runDiagnostics(
  reading: Partial<Reading>,
  refrigerant: string,
  systemType: string,
  nominalTonnage: number | null,
  nominalAirflow: number | null,
  meteringDevice: string | null
): DiagnosticCheck[] {
  const checks: DiagnosticCheck[] = [];
  const isTXV = meteringDevice === "TXV" || meteringDevice === "EEV";

  if (reading.lowPressure != null && reading.suctionLineTemp != null) {
    const sh = calculateSuperheat(reading.lowPressure, reading.suctionLineTemp, refrigerant);
    if (sh !== null) {
      let status: DiagnosticCheck["status"] = "pass";
      let message = "Superheat is within normal range";
      let severity: DiagnosticCheck["severity"] = "info";
      const targetMin = isTXV ? 5 : 8;
      const targetMax = isTXV ? 15 : 20;
      if (sh < 3) {
        status = "fail"; severity = "critical";
        message = "Superheat dangerously low - risk of liquid slugging compressor. Check for overcharge or metering device failure.";
      } else if (sh < targetMin) {
        status = "warning"; severity = "warning";
        message = "Superheat slightly low - monitor for potential overcharge.";
      } else if (sh > targetMax + 5) {
        status = "fail"; severity = "critical";
        message = "Superheat too high - possible undercharge, restriction, or metering device issue.";
      } else if (sh > targetMax) {
        status = "warning"; severity = "warning";
        message = "Superheat slightly high - check charge and airflow.";
      }
      checks.push({ category: "Refrigerant Charge", parameter: "Superheat", value: sh, unit: "°F", status, targetMin, targetMax, message, severity });
    }
    const satTemp = getSatTemp(reading.lowPressure, refrigerant);
    if (satTemp !== null) {
      checks.push({
        category: "Refrigerant Charge", parameter: "Low Side Saturation Temp",
        value: satTemp, unit: "°F", status: "info", targetMin: null, targetMax: null,
        message: `Low pressure ${reading.lowPressure} PSIG = ${satTemp}°F saturation`, severity: "info"
      });
    }
  }

  if (reading.highPressure != null && reading.liquidLineTemp != null) {
    const sc = calculateSubcooling(reading.highPressure, reading.liquidLineTemp, refrigerant);
    if (sc !== null) {
      let status: DiagnosticCheck["status"] = "pass";
      let message = "Subcooling is within normal range";
      let severity: DiagnosticCheck["severity"] = "info";
      if (sc < 3) {
        status = "fail"; severity = "critical";
        message = "Subcooling too low - possible undercharge or condenser restriction.";
      } else if (sc < 5) {
        status = "warning"; severity = "warning";
        message = "Subcooling slightly low.";
      } else if (sc > 18) {
        status = "fail"; severity = "critical";
        message = "Subcooling too high - possible overcharge or liquid line restriction.";
      } else if (sc > 14) {
        status = "warning"; severity = "warning";
        message = "Subcooling slightly high.";
      }
      checks.push({ category: "Refrigerant Charge", parameter: "Subcooling", value: sc, unit: "°F", status, targetMin: 5, targetMax: 14, message, severity });
    }
    const satTemp = getSatTemp(reading.highPressure, refrigerant);
    if (satTemp !== null) {
      checks.push({
        category: "Refrigerant Charge", parameter: "High Side Saturation Temp",
        value: satTemp, unit: "°F", status: "info", targetMin: null, targetMax: null,
        message: `High pressure ${reading.highPressure} PSIG = ${satTemp}°F saturation`, severity: "info"
      });
    }
  }

  if (reading.lowPressure != null && reading.highPressure != null) {
    const cr = calculateCompressionRatio(reading.highPressure, reading.lowPressure, reading.atmosphericPressure ?? 14.696);
    let status: DiagnosticCheck["status"] = "pass";
    let message = "Compression ratio is within normal range";
    let severity: DiagnosticCheck["severity"] = "info";
    if (cr > 4.0) {
      status = "fail"; severity = "critical";
      message = "Compression ratio too high - excessive compressor stress.";
    } else if (cr > 3.5) {
      status = "warning"; severity = "warning";
      message = "Compression ratio elevated - monitor closely.";
    } else if (cr < 1.5) {
      status = "warning"; severity = "warning";
      message = "Compression ratio very low - check system operation.";
    }
    checks.push({ category: "Compressor", parameter: "Compression Ratio", value: cr, unit: ":1", status, targetMin: 2.0, targetMax: 3.5, message, severity });
  }

  if (reading.returnTemp != null && reading.supplyTemp != null) {
    const dt = Math.round((reading.returnTemp - reading.supplyTemp) * 10) / 10;
    let targetSplit: number | null = null;
    if (reading.outdoorAirTemp != null) {
      targetSplit = calculateTempSplitTarget(reading.returnTemp, reading.returnRh ?? null, reading.outdoorAirTemp);
    }
    const targetMin = 14;
    const targetMax = 22;
    let status: DiagnosticCheck["status"] = "pass";
    let message = "Temperature split is within normal range";
    let severity: DiagnosticCheck["severity"] = "info";
    if (dt < targetMin) {
      status = "fail"; severity = "critical";
      message = "Temperature split too low - check airflow, refrigerant charge, or coil condition.";
    } else if (dt > targetMax) {
      status = "fail"; severity = "critical";
      message = "Temperature split too high - possible low airflow or dirty filter.";
    } else if (dt < 16 || dt > 20) {
      status = "warning"; severity = "warning";
      message = dt < 16 ? "Temperature split slightly low." : "Temperature split slightly high.";
    }
    checks.push({
      category: "Air Distribution",
      parameter: "Temperature Split",
      value: dt, unit: "°F", status, targetMin, targetMax,
      message: targetSplit != null ? `${message} Target: ${targetSplit}°F` : message,
      severity
    });
  }

  if (reading.totalExternalStaticPressure != null) {
    const sp = reading.totalExternalStaticPressure;
    let status: DiagnosticCheck["status"] = "pass";
    let message = "Static pressure is within normal range";
    let severity: DiagnosticCheck["severity"] = "info";
    if (sp > 0.8) {
      status = "fail"; severity = "critical";
      message = "Static pressure too high - check for restrictions, dirty filter, or undersized ductwork.";
    } else if (sp > 0.5) {
      status = "warning"; severity = "warning";
      message = "Static pressure elevated.";
    } else if (sp < 0.1) {
      status = "warning"; severity = "warning";
      message = "Static pressure very low - possible duct leak.";
    }
    checks.push({ category: "Air Distribution", parameter: "Total External Static Pressure", value: sp, unit: "inH2O", status, targetMin: 0.2, targetMax: 0.5, message, severity });
  }

  if (reading.dischargeLineTemp != null) {
    let status: DiagnosticCheck["status"] = "pass";
    let message = "Discharge temperature is normal";
    let severity: DiagnosticCheck["severity"] = "info";
    if (reading.dischargeLineTemp > 250) {
      status = "fail"; severity = "critical";
      message = "Discharge temperature dangerously high - immediate attention needed.";
    } else if (reading.dischargeLineTemp > 225) {
      status = "warning"; severity = "warning";
      message = "Discharge temperature elevated - monitor closely.";
    }
    checks.push({ category: "Compressor", parameter: "Discharge Line Temp", value: reading.dischargeLineTemp, unit: "°F", status, targetMin: 140, targetMax: 225, message, severity });
  }

  if (reading.condenserVoltage != null) {
    let status: DiagnosticCheck["status"] = "pass";
    let message = "Condenser voltage in range";
    let severity: DiagnosticCheck["severity"] = "info";
    if (reading.condenserVoltage < 207 || reading.condenserVoltage > 253) {
      status = "fail"; severity = "critical";
      message = "Voltage out of utilization range (207-253V for 230V nominal).";
    } else if (reading.condenserVoltage < 215 || reading.condenserVoltage > 245) {
      status = "warning"; severity = "warning";
      message = "Voltage approaching limits.";
    }
    checks.push({ category: "Electrical System", parameter: "Condenser Voltage", value: reading.condenserVoltage, unit: "V", status, targetMin: 207, targetMax: 253, message, severity });
  }

  if (reading.ahuVoltage != null) {
    let status: DiagnosticCheck["status"] = "pass";
    let message = "AHU voltage in range";
    let severity: DiagnosticCheck["severity"] = "info";
    if (reading.ahuVoltage < 108 && reading.ahuVoltage > 10) {
      status = "fail"; severity = "critical";
      message = "AHU voltage too low.";
    } else if (reading.ahuVoltage > 132) {
      status = "fail"; severity = "critical";
      message = "AHU voltage too high.";
    }
    checks.push({ category: "Electrical System", parameter: "AHU Voltage", value: reading.ahuVoltage, unit: "V", status, targetMin: 108, targetMax: 132, message, severity });
  }

  if (reading.outdoorAirTemp != null) {
    checks.push({ category: "Environment", parameter: "Outdoor Air Temp", value: reading.outdoorAirTemp, unit: "°F", status: "info", targetMin: null, targetMax: null, message: `Outdoor temperature: ${reading.outdoorAirTemp}°F`, severity: "info" });
  }

  if (reading.airflowEstimated != null) {
    const tons = nominalTonnage || 3;
    const cfmPerTon = reading.airflowEstimated / tons;
    let status: DiagnosticCheck["status"] = "pass";
    let message = `Airflow: ${reading.airflowEstimated} CFM (${Math.round(cfmPerTon)} CFM/ton)`;
    let severity: DiagnosticCheck["severity"] = "info";
    if (cfmPerTon < 300) {
      status = "fail"; severity = "critical";
      message = `Low airflow: ${Math.round(cfmPerTon)} CFM/ton. Target 350-400 CFM/ton.`;
    } else if (cfmPerTon < 350) {
      status = "warning"; severity = "warning";
      message = `Airflow slightly low: ${Math.round(cfmPerTon)} CFM/ton.`;
    } else if (cfmPerTon > 500) {
      status = "warning"; severity = "warning";
      message = `Airflow high: ${Math.round(cfmPerTon)} CFM/ton. May reduce dehumidification.`;
    }
    checks.push({ category: "Air Distribution", parameter: "Estimated Airflow", value: reading.airflowEstimated, unit: "SCFM", status, targetMin: 350 * tons, targetMax: 400 * tons, message, severity });
  }

  return checks;
}

export function getOverallStatus(checks: DiagnosticCheck[]): "pass" | "warning" | "fail" {
  if (checks.some((c) => c.status === "fail")) return "fail";
  if (checks.some((c) => c.status === "warning")) return "warning";
  return "pass";
}

export interface HvacRecommendation {
  priority: "critical" | "high" | "medium" | "low";
  category: string;
  title: string;
  detail: string;
  rootCause: string;
}

export function generateRecommendations(checks: DiagnosticCheck[]): string[] {
  const structured = generateStructuredRecommendations(checks);
  return structured.map(r => r.detail);
}

export function generateStructuredRecommendations(checks: DiagnosticCheck[]): HvacRecommendation[] {
  const recs: HvacRecommendation[] = [];
  const get = (param: string) => checks.find(c => c.parameter === param);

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
  const afVal = af?.value ?? null;

  const shHigh = sh && (sh.status === "fail" || sh.status === "warning") && shVal !== null && shVal > 15;
  const shLow = sh && (sh.status === "fail" || sh.status === "warning") && shVal !== null && shVal < 5;
  const scHigh = sc && (sc.status === "fail" || sc.status === "warning") && scVal !== null && scVal > 14;
  const scLow = sc && (sc.status === "fail" || sc.status === "warning") && scVal !== null && scVal < 5;
  const crHigh = cr && (cr.status === "fail" || cr.status === "warning") && crVal !== null && crVal > 3.5;
  const espHigh = esp && (esp.status === "fail" || esp.status === "warning") && espVal !== null && espVal > 0.5;
  const dtLow = dt && (dt.status === "fail" || dt.status === "warning") && dtVal !== null && dtVal < 14;
  const dtHigh = dt && (dt.status === "fail" || dt.status === "warning") && dtVal !== null && dtVal > 22;
  const dltHigh = dlt && (dlt.status === "fail" || dlt.status === "warning") && dltVal !== null && dltVal > 225;
  const afLow = af && (af.status === "fail" || af.status === "warning") && afVal !== null;

  if (shHigh && scLow) {
    recs.push({
      priority: "critical", category: "Refrigerant Charge",
      title: "System Undercharged",
      detail: `High superheat (${shVal}°F) combined with low subcooling (${scVal}°F) is a classic indicator of insufficient refrigerant charge. Perform a leak search on all brazed joints, service valves, and the evaporator coil. If no leaks are found, weigh in refrigerant per manufacturer specifications.`,
      rootCause: "Insufficient refrigerant in the system reduces both evaporator flooding and liquid in the condenser."
    });
  } else if (shLow && scHigh) {
    recs.push({
      priority: "critical", category: "Refrigerant Charge",
      title: "System Overcharged",
      detail: `Low superheat (${shVal}°F) and high subcooling (${scVal}°F) indicate excessive refrigerant charge. Risk of liquid slugging the compressor. Recover excess refrigerant and weigh charge to manufacturer specs. If a TXV system, also verify the TXV sensing bulb is properly insulated and mounted at 4 or 8 o'clock on the suction line.`,
      rootCause: "Excess refrigerant floods the evaporator and backs up liquid in the condenser."
    });
  } else if (shHigh && !scLow) {
    if (espHigh || afLow) {
      recs.push({
        priority: "critical", category: "Airflow",
        title: "Low Evaporator Airflow Causing High Superheat",
        detail: `High superheat (${shVal}°F) with ${espHigh ? `elevated static pressure (${espVal} inH₂O)` : "low airflow"} suggests restricted airflow across the evaporator is the root cause rather than charge. Check: dirty/restrictive air filter, dirty evaporator coil, closed/blocked supply registers, undersized return grille, collapsed flex duct, or blower running at incorrect speed. Correct airflow first, then reassess superheat.`,
        rootCause: "Reduced airflow means less heat transfer to the refrigerant, starving the evaporator and raising superheat."
      });
    } else {
      recs.push({
        priority: "high", category: "Refrigerant Charge",
        title: "Elevated Superheat",
        detail: `Superheat reading of ${shVal}°F is above the target range. Possible causes: low refrigerant charge, metering device restriction (check for icing at the metering device inlet), or a partially blocked liquid line filter-drier. On piston systems, verify correct piston orifice size for the outdoor unit tonnage and refrigerant type.`,
        rootCause: "Insufficient refrigerant flow through the metering device relative to the heat load."
      });
    }
  } else if (shLow && !scHigh) {
    recs.push({
      priority: "high", category: "Refrigerant Charge",
      title: "Low Superheat - Compressor Flood Risk",
      detail: `Superheat of ${shVal}°F risks liquid refrigerant reaching the compressor. On TXV systems: check that the sensing bulb has good thermal contact with the suction line and is properly insulated. On piston systems: verify correct piston size, check for overcharge, and confirm airflow is not excessive. Monitor compressor amperage for signs of liquid slugging.`,
      rootCause: "Too much refrigerant boiling in the evaporator, often from metering device overfeeding or excessive airflow."
    });
  }

  if (scHigh && !shLow) {
    recs.push({
      priority: "high", category: "Refrigerant Charge",
      title: "High Subcooling - Possible Liquid Line Restriction",
      detail: `Subcooling of ${scVal}°F exceeds the target range. If superheat is also high, the system is likely undercharged with a liquid line restriction. Check the filter-drier for a temperature drop across it (more than 2°F indicates restriction). Also check for kinked liquid line, closed service valve, or a non-condensable gas (air) in the system. If the system was recently overcharged, recover to manufacturer specs.`,
      rootCause: "Liquid refrigerant is being backed up in the condenser, either from restriction downstream or excess charge."
    });
  } else if (scLow && !shHigh) {
    recs.push({
      priority: "high", category: "Condenser",
      title: "Low Subcooling - Condenser Issue",
      detail: `Subcooling of ${scVal}°F is below target. Check condenser for: dirty coils (wash if needed), restricted airflow (debris, vegetation within 2 feet), condenser fan motor running at correct speed, and correct fan rotation. On hot days above 95°F, reduced subcooling may be partially due to high ambient. Also verify refrigerant charge level.`,
      rootCause: "Insufficient heat rejection at the condenser allows refrigerant to leave without adequate liquid subcooling."
    });
  }

  if (crHigh) {
    recs.push({
      priority: "high", category: "Compressor",
      title: "Excessive Compression Ratio",
      detail: `Compression ratio of ${crVal}:1 exceeds normal range (2.0-3.5:1). This increases compressor wear, reduces efficiency, and elevates discharge temperatures. Check: condenser coil cleanliness, condenser fan operation, adequate airflow clearance around the unit, and evaporator airflow. High compression ratios reduce compressor oil viscosity and can lead to premature failure.`,
      rootCause: "Large pressure differential between suction and discharge, typically from poor heat rejection or low suction pressure."
    });
  }

  if (dltHigh) {
    const additionalContext = crHigh
      ? " The high compression ratio is likely contributing to elevated discharge temperatures."
      : "";
    recs.push({
      priority: "critical", category: "Compressor",
      title: "High Discharge Temperature",
      detail: `Discharge line temperature of ${dltVal}°F exceeds safe limits. ${dltVal! > 250 ? "IMMEDIATE ACTION REQUIRED - risk of compressor oil breakdown and thermal damage." : "Monitor closely."} Check: low superheat causing liquid slugging (no), high superheat from undercharge or restricted airflow, dirty condenser, failed condenser fan, non-condensables in system, or compressor valve wear.${additionalContext} Discharge temps above 225°F accelerate oil carbonization and reduce compressor lifespan.`,
      rootCause: "Heat of compression plus superheat exceeds the condenser's ability to reject heat."
    });
  }

  if (dtHigh) {
    recs.push({
      priority: "high", category: "Air Distribution",
      title: "Temperature Split Too High",
      detail: `Temperature split of ${dtVal}°F exceeds the normal 14-22°F range, indicating insufficient airflow across the evaporator coil. Check: dirty air filter, dirty or iced evaporator coil, blower motor speed setting (should be on correct tap for cooling), blower wheel buildup, closed or blocked supply registers, crushed flex duct, and return grille sizing. ${espHigh ? `The elevated static pressure (${espVal} inH₂O) confirms airflow restriction.` : "Measure total external static pressure to confirm."}`,
      rootCause: "Low airflow causes the air to stay in contact with the coil longer, creating an excessive temperature drop."
    });
  } else if (dtLow) {
    const chargeProblem = shHigh ? " The elevated superheat suggests a charge issue may be contributing." : "";
    recs.push({
      priority: "high", category: "Air Distribution",
      title: "Temperature Split Too Low",
      detail: `Temperature split of ${dtVal}°F is below the normal 14-22°F range, indicating reduced cooling capacity. Possible causes: low refrigerant charge, excessive airflow (blower set too high), dirty condenser reducing system capacity, or compressor not running at full capacity.${chargeProblem} On multi-speed systems, verify the blower is set to the correct cooling speed tap.`,
      rootCause: "The system is not removing enough heat from the air passing over the evaporator."
    });
  }

  if (espHigh && !dtHigh) {
    recs.push({
      priority: "high", category: "Air Distribution",
      title: "High Static Pressure",
      detail: `Total external static pressure of ${espVal} inH₂O exceeds the recommended 0.5 inH₂O maximum. This reduces airflow and system efficiency. Check: dirty/restrictive air filter (upgrade to appropriate MERV rating), undersized ductwork, excessive duct length or fittings, closed dampers, and undersized return grille. Consider measuring individual supply and return static to isolate the restriction. Ductwork should be designed for no more than 0.08 inH₂O per 100 ft of equivalent length.`,
      rootCause: "Airflow restriction in the duct system forces the blower to work against excessive resistance."
    });
  }

  if (espVal !== null && espVal < 0.1 && esp?.status !== "pass") {
    recs.push({
      priority: "medium", category: "Air Distribution",
      title: "Very Low Static Pressure - Possible Duct Leak",
      detail: `Total external static pressure of ${espVal} inH₂O is unusually low. This often indicates significant duct leakage, a disconnected duct run, or the static pressure probe placement needs adjustment. Inspect ductwork for disconnected joints, especially in unconditioned spaces (attic, crawlspace). Duct leakage testing (duct blaster) is recommended. Typical duct leakage rates are 25-40% in older systems.`,
      rootCause: "Air is escaping the duct system before reaching the conditioned space."
    });
  }

  if (cv && (cv.status === "fail" || cv.status === "warning") && cv.value !== null) {
    const v = cv.value;
    const low = v < 215;
    recs.push({
      priority: v < 207 || v > 253 ? "critical" : "medium",
      category: "Electrical",
      title: `Condenser Voltage ${low ? "Low" : "High"}`,
      detail: `Condenser voltage of ${v}V is ${low ? "below" : "above"} the acceptable ±10% range for 230V nominal (207-253V). ${low ? "Low voltage increases amperage draw, causes motor overheating, and can damage the compressor. Check: wire gauge adequate for the circuit length, loose connections at the disconnect or contactor, utility supply voltage, and shared circuits with other high-draw loads." : "High voltage can damage capacitors and control boards. Check: utility supply, transformer taps, and main panel voltage."} Measure voltage under load at the contactor to get accurate readings.`,
      rootCause: low ? "Insufficient voltage supply due to undersized wiring, loose connections, or utility issues." : "Excessive supply voltage from utility or transformer settings."
    });
  }

  if (av && (av.status === "fail" || av.status === "warning") && av.value !== null) {
    const v = av.value;
    recs.push({
      priority: v < 108 || v > 132 ? "critical" : "medium",
      category: "Electrical",
      title: `AHU Voltage ${v < 120 ? "Low" : "High"}`,
      detail: `Air handler voltage of ${v}V is outside the acceptable ±10% range for 120V nominal (108-132V). Check electrical connections, circuit breaker, wire gauge for the run length, and verify the transformer output if the AHU uses a step-down transformer. Incorrect voltage affects blower motor speed and can damage ECM motor controllers.`,
      rootCause: "Voltage irregularity at the air handler affecting motor performance."
    });
  }

  if (afLow && af?.value !== null) {
    const alreadyCoveredByDt = dtHigh && espHigh;
    if (!alreadyCoveredByDt) {
      recs.push({
        priority: "high", category: "Air Distribution",
        title: "Low System Airflow",
        detail: `Estimated airflow is below the recommended 350-400 CFM per ton for cooling. Low airflow reduces capacity, lowers evaporator temperatures (risk of coil icing), and increases humidity in the space. Check: filter condition, blower speed setting, duct sizing, return grille area (minimum 2 sq ft per ton), and supply register restrictions. On ECM motors, verify the motor is ramping to the correct speed.`,
        rootCause: "Airflow through the system is insufficient for proper heat exchange at the evaporator."
      });
    }
  }

  if (shHigh && dltHigh && crHigh) {
    recs.push({
      priority: "critical", category: "System",
      title: "Compressor Operating Under Severe Stress",
      detail: "The combination of high superheat, high discharge temperature, and high compression ratio indicates the compressor is operating well outside its envelope. Immediate service is needed. Prioritize: (1) check condenser fan and coil, (2) check refrigerant charge, (3) verify evaporator airflow. Continued operation risks compressor failure.",
      rootCause: "Multiple system failures compounding to create extreme compressor operating conditions."
    });
  }

  if (espHigh && shHigh && dtHigh) {
    recs.push({
      priority: "critical", category: "System",
      title: "Airflow Restriction Affecting Entire System",
      detail: "High static pressure, high superheat, and high temperature split all point to a severe airflow restriction as the primary issue. The evaporator cannot transfer adequate heat to the refrigerant due to low airflow. Fix the airflow problem FIRST (filter, coil, ductwork) before adjusting refrigerant charge.",
      rootCause: "Restricted airflow is the root cause cascading into charge symptoms."
    });
  }

  if (checks.every(c => c.status === "pass" || c.status === "info")) {
    recs.push({
      priority: "low", category: "System",
      title: "System Operating Normally",
      detail: "All measured parameters are within acceptable ranges. The system appears to be operating as designed. Recommend documenting these baseline readings for future comparison. Schedule preventive maintenance per manufacturer recommendations.",
      rootCause: "No issues detected."
    });
  }

  recs.sort((a, b) => {
    const order = { critical: 0, high: 1, medium: 2, low: 3 };
    return order[a.priority] - order[b.priority];
  });

  return recs;
}

function barToPsig(bar: number): number {
  return Math.round((bar * 14.5038 - 14.696) * 100) / 100;
}

function celsiusToFahrenheit(c: number): number {
  return Math.round((c * 9 / 5 + 32) * 100) / 100;
}

function kelvinToDeltaF(k: number): number {
  return Math.round(k * 9 / 5 * 100) / 100;
}

export interface TestoImportResult {
  reading: Partial<Reading>;
  devices: string[];
  refrigerant: string | null;
  fieldCount: number;
}

function parseTjfFormat(parsed: any): TestoImportResult | null {
  if (!parsed.channels || !Array.isArray(parsed.channels)) return null;

  const reading: Partial<Reading> = {};
  const devices: string[] = [];
  let refrigerant: string | null = null;

  if (parsed.device && Array.isArray(parsed.device)) {
    for (const d of parsed.device) {
      if (d.name) devices.push(d.name);
    }
  }

  if (parsed.properties && Array.isArray(parsed.properties)) {
    for (const prop of parsed.properties) {
      if (prop.name === "refrigerant" && prop.values?.[0]?.value) {
        refrigerant = prop.values[0].value;
      }
      if (prop.name === "outdoorDryBulb" && prop.values?.[0]?.value != null) {
        const val = parseFloat(prop.values[0].value);
        if (!isNaN(val)) {
          const desc = prop.values?.[0]?.description || "";
          reading.outdoorAirTemp = desc.includes("°F") ? val : celsiusToFahrenheit(val);
        }
      }
      if (prop.name === "returnAirWetBulb" && prop.values?.[0]?.value != null) {
        const val = parseFloat(prop.values[0].value);
        if (!isNaN(val)) {
          const desc = prop.values?.[0]?.description || "";
          reading.returnWetBulb = desc.includes("°F") ? val : celsiusToFahrenheit(val);
        }
      }
    }
  }

  for (const channel of parsed.channels) {
    const lastValue = channel.values?.[channel.values.length - 1];
    if (!lastValue) continue;

    const val = parseFloat(lastValue.value);
    if (isNaN(val)) continue;

    const unitName = (channel.unit?.name || "").toLowerCase();
    const channelName = (channel.name || "").toLowerCase();
    const channelType = (channel.type || "").toLowerCase();
    const valueType = lastValue.additionalData?.find((d: any) => d.name === "valueType")?.description || "";
    const isBar = unitName.includes("bar");
    const isPsi = unitName.includes("psi");
    const isCelsius = unitName === "°c";
    const isFahrenheit = unitName === "°f";
    const isKelvin = unitName === "k";
    const isRh = unitName.includes("%") || unitName.includes("rh");
    const isDewPoint = channelName.includes("dew") || channelName.includes("td") || channelType.includes("dew");
    const isHumidity = isRh || channelName.includes("humid") || channelName.includes("rh") || channelType.includes("humid") || channelType.includes("rh");
    const isTemp = isCelsius || isFahrenheit;
    const isPa = unitName.includes("pa") && !unitName.includes("psi");
    const isInWc = unitName.includes("inwc") || unitName.includes("in.wc") || unitName.includes("\"wc") || unitName.includes("iwg");

    const tempF = isCelsius ? celsiusToFahrenheit(val) : val;

    switch (valueType) {
      case "ND":
        reading.lowPressure = isBar ? barToPsig(val) : isPsi ? val : barToPsig(val);
        break;
      case "HD":
        reading.highPressure = isBar ? barToPsig(val) : isPsi ? val : barToPsig(val);
        break;
      case "to":
        break;
      case "tc":
        break;
      case "toh":
        if (isTemp) reading.suctionLineTemp = tempF;
        break;
      case "tcu":
        if (isTemp) reading.liquidLineTemp = tempF;
        break;
      default: {
        if (isKelvin && valueType === "") {
          if (!reading.superheat) {
            reading.superheat = kelvinToDeltaF(val);
          } else if (!reading.subcooling) {
            reading.subcooling = kelvinToDeltaF(Math.abs(val));
          }
        }

        if (isDewPoint && isTemp) {
          if (!reading.dewPoint) reading.dewPoint = tempF;
        } else if (isHumidity && !isDewPoint) {
          const rhVal = isRh ? val : val;
          if (!reading.returnRh) reading.returnRh = rhVal;
          else if (!reading.supplyRh) reading.supplyRh = rhVal;
        } else if (isTemp && valueType === "") {
          if (!reading.returnTemp) reading.returnTemp = tempF;
          else if (!reading.supplyTemp) reading.supplyTemp = tempF;
          else if (!reading.outdoorAirTemp) reading.outdoorAirTemp = tempF;
        }

        if (isPa || isInWc) {
          const pressInWc = isPa ? val * 0.00401865 : val;
          if (!reading.totalExternalStaticPressure) reading.totalExternalStaticPressure = pressInWc;
        }

        break;
      }
    }
  }

  const fieldCount = Object.keys(reading).length;
  return fieldCount > 0 ? { reading, devices, refrigerant, fieldCount } : null;
}

export function parseTestoJson(data: string): Partial<Reading> | null {
  let parsed: any = null;

  try {
    const jsonStr = atob(data);
    parsed = JSON.parse(jsonStr);
  } catch {}

  if (!parsed) {
    try {
      parsed = JSON.parse(data);
    } catch {
      return null;
    }
  }

  const tjfResult = parseTjfFormat(parsed);
  if (tjfResult) return tjfResult.reading;

  const reading: Partial<Reading> = {};
  const fieldMap: Record<string, keyof Reading> = {
    lowPressure: "lowPressure", low_pressure: "lowPressure",
    highPressure: "highPressure", high_pressure: "highPressure",
    suctionLineTemp: "suctionLineTemp", suction_line_temp: "suctionLineTemp",
    liquidLineTemp: "liquidLineTemp", liquid_line_temp: "liquidLineTemp",
    dischargeLineTemp: "dischargeLineTemp", discharge_line_temp: "dischargeLineTemp",
    outdoorAirTemp: "outdoorAirTemp", outdoor_air_temp: "outdoorAirTemp",
    returnTemp: "returnTemp", return_temp: "returnTemp",
    returnRh: "returnRh", return_rh: "returnRh",
    returnWetBulb: "returnWetBulb", return_wet_bulb: "returnWetBulb",
    supplyTemp: "supplyTemp", supply_temp: "supplyTemp",
    supplyRh: "supplyRh", supply_rh: "supplyRh",
    supplyWetBulb: "supplyWetBulb", supply_wet_bulb: "supplyWetBulb",
    condenserVoltage: "condenserVoltage", condenser_voltage: "condenserVoltage",
    condenserAmperage: "condenserAmperage", condenser_amperage: "condenserAmperage",
    ahuVoltage: "ahuVoltage", ahu_voltage: "ahuVoltage",
    ahuAmperage: "ahuAmperage", ahu_amperage: "ahuAmperage",
    atmosphericPressure: "atmosphericPressure", atmospheric_pressure: "atmosphericPressure",
    elevation: "elevation",
    weatherTemp: "weatherTemp", weather_temp: "weatherTemp",
    weatherHumidity: "weatherHumidity", weather_humidity: "weatherHumidity",
    dewPoint: "dewPoint", dew_point: "dewPoint",
    totalExternalStaticPressure: "totalExternalStaticPressure",
    airflowEstimated: "airflowEstimated", airflow_estimated: "airflowEstimated",
  };
  for (const [jsonKey, schemaKey] of Object.entries(fieldMap)) {
    if (parsed[jsonKey] != null) {
      const val = parseFloat(parsed[jsonKey]);
      if (!isNaN(val)) (reading as any)[schemaKey] = val;
    }
  }

  return Object.keys(reading).length > 0 ? reading : null;
}

export function parseTestoTjf(data: string): TestoImportResult | null {
  let parsed: any = null;

  try {
    const jsonStr = atob(data);
    parsed = JSON.parse(jsonStr);
  } catch {}

  if (!parsed) {
    try {
      parsed = JSON.parse(data);
    } catch {
      return null;
    }
  }

  return parseTjfFormat(parsed);
}

export function parseTestoCsv(csvText: string): Partial<Reading> | null {
  const lines = csvText.trim().split(/\r?\n/).filter(l => l.trim().length > 0);
  if (lines.length < 2) return null;

  const reading: Partial<Reading> = {};

  const isThermalImage = lines.some((l, i) => i < 5 && l.toLowerCase().includes("thermal image"));
  if (isThermalImage) {
    const allTemps: number[] = [];
    for (const line of lines) {
      if (line.toLowerCase().includes("thermal image") || line.trim().length === 0) continue;
      const vals = line.split(",").map(v => parseFloat(v.trim())).filter(v => !isNaN(v) && v > -50 && v < 300);
      allTemps.push(...vals);
    }
    if (allTemps.length > 0) {
      const avg = allTemps.reduce((a, b) => a + b, 0) / allTemps.length;
      const min = Math.min(...allTemps);
      const max = Math.max(...allTemps);
      reading.returnTemp = Math.round(avg * 10) / 10;
      (reading as any).__thermalImage = true;
      (reading as any).__thermalMin = Math.round(min * 10) / 10;
      (reading as any).__thermalMax = Math.round(max * 10) / 10;
      (reading as any).__thermalAvg = Math.round(avg * 10) / 10;
      (reading as any).__thermalPixels = allTemps.length;
      return reading;
    }
    return null;
  }

  let headerIdx = 0;
  for (let i = 0; i < Math.min(lines.length, 10); i++) {
    const line = lines[i].toLowerCase();
    if (line.includes("temp") || line.includes("press") || line.includes("humid") || line.includes("channel") || line.includes("time") || line.includes("date")) {
      headerIdx = i;
      break;
    }
  }

  const headerLine = lines[headerIdx];
  const sep = headerLine.includes("\t") ? "\t" : headerLine.includes(";") ? ";" : ",";
  const headers = headerLine.split(sep).map(h => h.trim().replace(/^"|"$/g, "").toLowerCase());

  let lastDataIdx = lines.length - 1;
  while (lastDataIdx > headerIdx) {
    const testLine = lines[lastDataIdx].trim();
    if (testLine.length > 0 && !testLine.toLowerCase().startsWith("average") && !testLine.toLowerCase().startsWith("min") && !testLine.toLowerCase().startsWith("max")) {
      break;
    }
    lastDataIdx--;
  }
  if (lastDataIdx <= headerIdx) return null;
  const values = lines[lastDataIdx].split(sep).map(v => v.trim().replace(/^"|"$/g, ""));

  const colMap: Record<string, keyof Reading> = {};
  let tempColumns: { idx: number; header: string }[] = [];

  for (let i = 0; i < headers.length; i++) {
    const h = headers[i];
    if ((h.includes("low") || h.includes("lp") || h.includes("suction")) && h.includes("press"))
      colMap[String(i)] = "lowPressure";
    else if ((h.includes("high") || h.includes("hp") || h.includes("discharge") || h.includes("liquid")) && h.includes("press"))
      colMap[String(i)] = "highPressure";
    else if (h.includes("suction") && h.includes("temp"))
      colMap[String(i)] = "suctionLineTemp";
    else if (h.includes("liquid") && h.includes("temp"))
      colMap[String(i)] = "liquidLineTemp";
    else if (h.includes("discharge") && h.includes("temp"))
      colMap[String(i)] = "dischargeLineTemp";
    else if ((h.includes("outdoor") || h.includes("ambient") || h.includes("oat")) && h.includes("temp"))
      colMap[String(i)] = "outdoorAirTemp";
    else if (h.includes("supply") && h.includes("temp"))
      colMap[String(i)] = "supplyTemp";
    else if (h.includes("return") && h.includes("temp"))
      colMap[String(i)] = "returnTemp";
    else if (h.includes("return") && (h.includes("rh") || h.includes("humid")))
      colMap[String(i)] = "returnRh";
    else if (h.includes("supply") && (h.includes("rh") || h.includes("humid")))
      colMap[String(i)] = "supplyRh";
    else if (h.includes("dew") && h.includes("point"))
      colMap[String(i)] = "dewPoint";
    else if (h.includes("static") && h.includes("press"))
      colMap[String(i)] = "totalExternalStaticPressure";
    else if (h.includes("airflow") || h.includes("cfm") || h.includes("scfm"))
      colMap[String(i)] = "airflowEstimated";
    else if (h.includes("volt") && !h.includes("ahu") && !h.includes("air handler"))
      colMap[String(i)] = "condenserVoltage";
    else if (h.includes("amp") && !h.includes("ahu") && !h.includes("air handler"))
      colMap[String(i)] = "condenserAmperage";
    else if (h.includes("humidity") && !h.includes("return") && !h.includes("supply"))
      colMap[String(i)] = "weatherHumidity";
    else if (h.includes("elevation") || h.includes("altitude"))
      colMap[String(i)] = "elevation";
    else if ((h.includes("atm") || h.includes("baro")) && h.includes("press"))
      colMap[String(i)] = "atmosphericPressure";
    else if (h.includes("dew"))
      colMap[String(i)] = "dewPoint";
    else if (h.includes("humid") || h.includes("%rh") || h.includes("rh"))
      colMap[String(i)] = "returnRh";

    if (h.includes("temp") || h.includes("°f") || h.includes("°c") || h.includes("surface")) {
      tempColumns.push({ idx: i, header: h });
    }
  }

  if (tempColumns.length > 0 && Object.keys(colMap).filter(k => colMap[k]?.includes("Temp")).length === 0) {
    if (tempColumns.length === 1) {
      colMap[String(tempColumns[0].idx)] = "outdoorAirTemp";
    } else if (tempColumns.length >= 2) {
      const s = tempColumns.find(t => t.header.includes("s ") || t.header.includes("supply") || t.header.match(/\bs\b/) || t.header.includes("surface s"));
      const r = tempColumns.find(t => t.header.includes("r ") || t.header.includes("return") || t.header.match(/\br\b/) || t.header.includes("surface r"));
      if (s && r) {
        colMap[String(s.idx)] = "supplyTemp";
        colMap[String(r.idx)] = "returnTemp";
      } else {
        colMap[String(tempColumns[0].idx)] = "supplyTemp";
        colMap[String(tempColumns[1].idx)] = "returnTemp";
      }
      for (let t = 2; t < tempColumns.length; t++) {
        if (!colMap[String(tempColumns[t].idx)]) {
          colMap[String(tempColumns[t].idx)] = "outdoorAirTemp";
          break;
        }
      }
    }
  }

  for (const [idx, field] of Object.entries(colMap)) {
    const rawVal = values[parseInt(idx)];
    if (!rawVal) continue;
    const cleaned = rawVal.replace(/[^0-9.\-]/g, "");
    const val = parseFloat(cleaned);
    if (!isNaN(val)) (reading as any)[field] = val;
  }

  if (Object.keys(reading).length === 0) {
    for (let i = headerIdx + 1; i < lines.length; i++) {
      const parts = lines[i].split(sep).map(v => v.trim().replace(/^"|"$/g, ""));
      for (let j = 0; j < parts.length; j++) {
        const cleaned = parts[j].replace(/[^0-9.\-]/g, "");
        const val = parseFloat(cleaned);
        if (!isNaN(val) && val > -100 && val < 500) {
          if (!reading.supplyTemp) { reading.supplyTemp = val; continue; }
          if (!reading.returnTemp) { reading.returnTemp = val; continue; }
          if (!reading.outdoorAirTemp) { reading.outdoorAirTemp = val; break; }
        }
      }
      if (reading.supplyTemp || reading.returnTemp) break;
    }
  }

  return Object.keys(reading).length > 0 ? reading : null;
}
