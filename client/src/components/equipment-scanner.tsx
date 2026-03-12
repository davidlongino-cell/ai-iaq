import { useState, useRef, useCallback } from "react";
import { useMutation } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Camera, X, Loader2, CheckCircle2, AlertCircle, RotateCcw, ScanLine } from "lucide-react";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";

interface EquipmentScannerProps {
  sessionId: string;
  unitType: "outdoor" | "indoor";
  onClose: () => void;
}

interface ScanResult {
  manufacturer: string | null;
  modelNumber: string | null;
  serialNumber: string | null;
  refrigerantType: string | null;
  tonnage: number | null;
  seerRating: string | null;
  voltage: string | null;
  minCircuitAmpacity: string | null;
  maxFuseSize: string | null;
  rla: string | null;
  lra: string | null;
  yearManufactured: string | null;
}

export function EquipmentScanner({ sessionId, unitType, onClose }: EquipmentScannerProps) {
  const [capturedImage, setCapturedImage] = useState<string | null>(null);
  const [scanResult, setScanResult] = useState<ScanResult | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [cameraActive, setCameraActive] = useState(false);
  const { toast } = useToast();

  const startCamera = useCallback(async () => {
    try {
      setCameraActive(true);
      await new Promise(resolve => setTimeout(resolve, 100));
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment", width: { ideal: 1920 }, height: { ideal: 1080 } }
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.setAttribute("playsinline", "true");
        videoRef.current.setAttribute("webkit-playsinline", "true");
        videoRef.current.srcObject = stream;
        videoRef.current.onloadedmetadata = () => {
          videoRef.current?.play().catch(() => {});
        };
      }
    } catch (err) {
      setCameraActive(false);
      toast({ title: "Camera Error", description: "Could not access camera. Try uploading a photo instead.", variant: "destructive" });
    }
  }, [toast]);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(t => t.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  }, []);

  const capturePhoto = useCallback(() => {
    if (!videoRef.current || !canvasRef.current) return;
    const video = videoRef.current;
    const canvas = canvasRef.current;
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(video, 0, 0);
    const dataUrl = canvas.toDataURL("image/jpeg", 0.85);
    setCapturedImage(dataUrl);
    stopCamera();
  }, [stopCamera]);

  const handleFileUpload = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setCapturedImage(reader.result as string);
    };
    reader.readAsDataURL(file);
  }, []);

  const scanMutation = useMutation({
    mutationFn: async (imageBase64: string) => {
      const res = await apiRequest("POST", `/api/sessions/${sessionId}/scan-equipment`, {
        imageBase64,
        unitType
      });
      return res.json();
    },
    onSuccess: (data) => {
      setScanResult(data.equipmentData);
      queryClient.invalidateQueries({ queryKey: ["/api/sessions?slim=true"] });
      queryClient.invalidateQueries({ queryKey: ["/api/sessions", sessionId] });
      toast({ title: "Scan Complete", description: `${unitType === "outdoor" ? "Outdoor" : "Indoor"} unit data extracted successfully` });
    },
    onError: (err: any) => {
      toast({ title: "Scan Failed", description: err.message || "Could not read nameplate data", variant: "destructive" });
    }
  });

  const handleScan = () => {
    if (capturedImage) {
      scanMutation.mutate(capturedImage);
    }
  };

  const resetCapture = () => {
    setCapturedImage(null);
    setScanResult(null);
  };

  const ResultRow = ({ label, value }: { label: string; value: string | number | null | undefined }) => {
    if (value == null) return null;
    return (
      <div className="flex items-center justify-between py-1.5 border-b border-border/30 last:border-0">
        <span className="text-xs text-muted-foreground">{label}</span>
        <span className="text-xs font-medium text-foreground">{String(value)}</span>
      </div>
    );
  };

  return (
    <div className="fixed inset-0 z-50 bg-background flex flex-col">
      <div className="flex items-center justify-between p-3 border-b bg-card">
        <div className="flex items-center gap-2">
          <ScanLine className="w-5 h-5 text-primary" />
          <h2 className="text-sm font-semibold">
            Scan {unitType === "outdoor" ? "Outdoor" : "Indoor"} Unit Nameplate
          </h2>
        </div>
        <Button variant="ghost" size="icon" onClick={() => { stopCamera(); onClose(); }} data-testid="close-scanner">
          <X className="w-5 h-5" />
        </Button>
      </div>

      <div className="flex-1 overflow-auto">
        {!capturedImage && !cameraActive && (
          <div className="flex flex-col items-center justify-center gap-4 p-6 h-full">
            <div className="w-20 h-20 rounded-full bg-primary/10 flex items-center justify-center">
              <Camera className="w-10 h-10 text-primary" />
            </div>
            <p className="text-sm text-muted-foreground text-center max-w-xs">
              Take a photo of the {unitType} unit nameplate or data plate. Make sure the text is clear and well-lit.
            </p>
            <div className="flex flex-col gap-2 w-full max-w-xs">
              <Button onClick={startCamera} className="w-full" data-testid="start-camera-btn">
                <Camera className="w-4 h-4 mr-2" />
                Open Camera
              </Button>
              <Button variant="outline" onClick={() => fileInputRef.current?.click()} className="w-full" data-testid="upload-photo-btn">
                Upload Photo
              </Button>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={handleFileUpload}
                data-testid="file-input"
              />
            </div>
          </div>
        )}

        {cameraActive && (
          <div className="relative h-full bg-black flex items-center justify-center">
            <video ref={videoRef} className="max-h-full max-w-full object-cover w-full h-full" playsInline autoPlay muted webkit-playsinline="true" />
            <div className="absolute inset-x-0 bottom-0 p-4 flex justify-center">
              <Button
                size="lg"
                className="rounded-full w-16 h-16 bg-white hover:bg-gray-100 border-4 border-primary"
                onClick={capturePhoto}
                data-testid="capture-btn"
              >
                <div className="w-10 h-10 rounded-full bg-primary" />
              </Button>
            </div>
            <div className="absolute inset-0 pointer-events-none border-2 border-dashed border-white/30 m-8 rounded-lg" />
            <p className="absolute top-4 left-0 right-0 text-center text-white/80 text-xs">
              Center the nameplate in the frame
            </p>
          </div>
        )}

        {capturedImage && !scanResult && (
          <div className="flex flex-col items-center p-4 gap-4">
            <div className="relative w-full max-w-md rounded-lg overflow-hidden border">
              <img src={capturedImage} alt="Captured nameplate" className="w-full" />
              {scanMutation.isPending && (
                <div className="absolute inset-0 bg-black/50 flex flex-col items-center justify-center gap-2">
                  <Loader2 className="w-8 h-8 text-white animate-spin" />
                  <p className="text-white text-sm font-medium">Analyzing nameplate...</p>
                  <p className="text-white/70 text-xs">AI is reading the equipment data</p>
                </div>
              )}
            </div>
            {!scanMutation.isPending && (
              <div className="flex gap-2 w-full max-w-md">
                <Button variant="outline" onClick={resetCapture} className="flex-1" data-testid="retake-btn">
                  <RotateCcw className="w-4 h-4 mr-2" />
                  Retake
                </Button>
                <Button onClick={handleScan} className="flex-1" data-testid="scan-btn">
                  <ScanLine className="w-4 h-4 mr-2" />
                  Scan Nameplate
                </Button>
              </div>
            )}
          </div>
        )}

        {scanResult && (
          <div className="p-4 space-y-4">
            <div className="flex items-center gap-2 text-green-600">
              <CheckCircle2 className="w-5 h-5" />
              <span className="text-sm font-semibold">Equipment Data Extracted</span>
            </div>
            {capturedImage && (
              <div className="w-full max-w-md rounded-lg overflow-hidden border">
                <img src={capturedImage} alt="Scanned nameplate" className="w-full" />
              </div>
            )}
            <Card>
              <CardContent className="p-3">
                <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-1">
                  {unitType === "outdoor" ? "Outdoor" : "Indoor"} Unit Details
                </p>
                <ResultRow label="Manufacturer" value={scanResult.manufacturer} />
                <ResultRow label="Model Number" value={scanResult.modelNumber} />
                <ResultRow label="Serial Number" value={scanResult.serialNumber} />
                <ResultRow label="Refrigerant" value={scanResult.refrigerantType} />
                <ResultRow label="Tonnage" value={scanResult.tonnage} />
                <ResultRow label="SEER Rating" value={scanResult.seerRating} />
                <ResultRow label="Voltage" value={scanResult.voltage} />
                <ResultRow label="MCA" value={scanResult.minCircuitAmpacity} />
                <ResultRow label="Max Fuse/MOCP" value={scanResult.maxFuseSize} />
                <ResultRow label="RLA" value={scanResult.rla} />
                <ResultRow label="LRA" value={scanResult.lra} />
                <ResultRow label="Year Manufactured" value={scanResult.yearManufactured} />
              </CardContent>
            </Card>
            <div className="flex gap-2">
              <Button variant="outline" onClick={resetCapture} className="flex-1" data-testid="scan-another-btn">
                <RotateCcw className="w-4 h-4 mr-2" />
                Scan Again
              </Button>
              <Button onClick={() => { stopCamera(); onClose(); }} className="flex-1" data-testid="done-btn">
                <CheckCircle2 className="w-4 h-4 mr-2" />
                Done
              </Button>
            </div>
          </div>
        )}
      </div>

      <canvas ref={canvasRef} className="hidden" />
    </div>
  );
}
