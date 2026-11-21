"use client";

import React, { useEffect, useState, useRef, Suspense } from "react";
import Image from "next/image";
import Link from "next/link";
import { useSearchParams, useRouter } from "next/navigation";
import Magnet from "@/components/Magnet";
import { useSharedImage } from "@/context/SharedImageContext";
import { ActiveSpecimenBanner } from "@/components/ActiveSpecimenBanner";
import { 
  Activity, Database, ShieldAlert, Cpu, Search, Terminal,
  Eye, Download, Play, CheckCircle2, AlertTriangle, ArrowUpRight,
  Sliders, Layers, Split, RefreshCw, AlertCircle, Sparkles,
  PieChart, GitBranch, Shield, Compass, FileText, ChevronRight,
  ArrowLeft, BarChart3, Shuffle, Filter, SlidersHorizontal,
  Info, Maximize2, Share2, Layers2, UploadCloud, Check,
  Scale, Zap, ShieldCheck
} from "lucide-react";

const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

interface SingleModelGradCAM {
  modelType: string;
  modelName: string;
  targetClass: number;
  predictedClass: string;
  prediction: number;
  confidence: number;
  probabilities: Record<string, number>;
  overlayUrl: string;
  heatmapUrl: string;
  foregroundAttentionPct: number;
  backgroundLeakagePct: number;
  checkpointLoaded: boolean;
  activeCheckpoint: string;
  layer: string;
  humanExplanation: string;
}

interface GradCAMResult {
  filename: string;
  targetClass: number;
  predictedClass: string;
  prediction: number;
  confidence: number;
  probabilities: Record<string, number>;
  originalUrl?: string;
  maskUrl?: string;
  overlayUrl: string;
  heatmapUrl: string;
  foregroundAttentionPct: number;
  backgroundLeakagePct: number;
  checkpointLoaded: boolean;
  activeCheckpoint: string;
  layer: string;
  modelType?: string;
  modelName?: string;
  humanExplanation?: string;
  comparison?: {
    baseline: SingleModelGradCAM;
    corrected: SingleModelGradCAM;
    fusion: SingleModelGradCAM;
    agreement: {
      allAgree: boolean;
      summary: string;
      differences: string;
    };
  };
  disclaimer?: string;
}

const NICO_CLASSES = ["airplane", "bear", "bicycle", "bird", "car", "cat", "dog", "frog", "lion", "ship"];

const NICO_PRESETS = [
  { id: "NICO-01", name: "Airplane (Autumn)", file: "data/NICO_DG/autumn/airplane/autumn_0000039.jpg", tag: "Airplane in Autumn", badgeColor: "bg-amber-100 text-amber-800 border-amber-300" },
  { id: "NICO-02", name: "Bear (Autumn)", file: "data/NICO_DG/autumn/bear/autumn_000003.jpg", tag: "Bear in Autumn", badgeColor: "bg-emerald-100 text-emerald-800 border-emerald-300" },
  { id: "NICO-03", name: "Bicycle (Autumn)", file: "data/NICO_DG/autumn/bicycle/autumn_000003.jpg", tag: "Bicycle in Autumn", badgeColor: "bg-blue-100 text-blue-800 border-blue-300" },
  { id: "NICO-04", name: "Bird (Autumn)", file: "data/NICO_DG/autumn/bird/autumn_000008.jpg", tag: "Bird in Autumn", badgeColor: "bg-indigo-100 text-indigo-800 border-indigo-300" },
  { id: "NICO-05", name: "Car (Autumn)", file: "data/NICO_DG/autumn/car/autumn_000009.jpg", tag: "Car in Autumn", badgeColor: "bg-purple-100 text-purple-800 border-purple-300" },
  { id: "NICO-06", name: "Dog (Autumn)", file: "data/NICO_DG/autumn/dog/autumn_000005.jpg", tag: "Dog in Autumn", badgeColor: "bg-rose-100 text-rose-800 border-rose-300" },
  { id: "NICO-07", name: "Frog (Autumn)", file: "data/NICO_DG/autumn/frog/autumn_000007.jpg", tag: "Frog in Autumn", badgeColor: "bg-teal-100 text-teal-800 border-teal-300" },
  { id: "NICO-08", name: "Ship (Autumn)", file: "data/NICO_DG/autumn/ship/autumn_0000032.jpg", tag: "Ship in Autumn", badgeColor: "bg-cyan-100 text-cyan-800 border-cyan-300" },
];

const GRADCAM_PRESETS = [
  { id: "WB-0086", name: "Albatross (Land Shortcut)", file: "001.Black_footed_Albatross/Black_Footed_Albatross_0086_796062.jpg", tag: "Waterbird on Land", badgeColor: "bg-rose-100 text-rose-800 border-rose-300" },
  { id: "WB-0002", name: "Albatross (Conflict Specimen)", file: "001.Black_footed_Albatross/Black_Footed_Albatross_0002_55.jpg", tag: "Waterbird on Forest", badgeColor: "bg-amber-100 text-amber-800 border-amber-300" },
  { id: "WB-0031", name: "Albatross (Bamboo Flip)", file: "001.Black_footed_Albatross/Black_Footed_Albatross_0031_796116.jpg", tag: "Waterbird on Land", badgeColor: "bg-rose-100 text-rose-800 border-rose-300" },
  { id: "WB-0001", name: "Albatross (Aligned Specimen)", file: "001.Black_footed_Albatross/Black_Footed_Albatross_0046_18.jpg", tag: "Waterbird on Ocean", badgeColor: "bg-emerald-100 text-emerald-800 border-emerald-300" },
  { id: "WB-0041", name: "Flycatcher (Aligned)", file: "041.Scissor_tailed_Flycatcher/Scissor_Tailed_Flycatcher_0002_41762.jpg", tag: "Landbird on Forest", badgeColor: "bg-emerald-100 text-emerald-800 border-emerald-300" },
  { id: "WB-0023", name: "Laysan Albatross", file: "002.Laysan_Albatross/Laysan_Albatross_0023_1059.jpg", tag: "Waterbird on Land", badgeColor: "bg-amber-100 text-amber-800 border-amber-300" },
];

function GradCAMContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const { activeImage, activeDataset, setActiveDataset, setDatasetImage, setCustomImage, resetToDefault } = useSharedImage();

  // Params from Dataset Explorer or Image Analysis
  const paramFilename = searchParams.get("filename");
  const paramId = searchParams.get("id");
  const paramSplit = searchParams.get("split");

  // State
  const [targetClass, setTargetClass] = useState<number | null>(null);
  const [modelType, setModelType] = useState<"baseline" | "corrected" | "fusion">("baseline");
  const [compareAll, setCompareAll] = useState<boolean>(false);
  const [selectedLayer, setSelectedLayer] = useState<string>("layer4.2.conv3");
  const [viewMode, setViewMode] = useState<"quad" | "specimen" | "mask" | "saliency" | "composite">("quad");
  const [alphaBlend, setAlphaBlend] = useState<number>(65);

  const [data, setData] = useState<GradCAMResult | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const requestIdRef = useRef<number>(0);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setCustomImage(reader.result, file.name);
      }
    };
    reader.readAsDataURL(file);
    e.target.value = "";
  };

  const fetchGradCAM = async (overrideModel?: "baseline" | "corrected" | "fusion", overrideFilename?: string) => {
    if (!activeImage.isHydrated) return;
    const currentReqId = ++requestIdRef.current;
    setLoading(true);
    setError(null);
    setData(null);

    try {
      const activeM = overrideModel || modelType;
      const payload: any = {
        target_class: targetClass,
        model_type: activeM,
      };

      const fn = overrideFilename || (paramFilename && activeImage.imageType !== "custom" ? paramFilename : activeImage.datasetFilename);
      const isNico = activeDataset === "nico_plus" || Boolean(fn && (fn.includes("NICO") || fn.includes("nico")));
      const targetEndpoint = isNico ? `${API_BASE_URL}/api/nico/gradcam` : `${API_BASE_URL}/api/xai/gradcam`;

      if (activeImage.imageType === "custom" && activeImage.customBase64) {
        payload.image_base64 = activeImage.customBase64;
      } else if (fn) {
        payload.filename = fn;
      } else {
        payload.filename = isNico ? "data/NICO_DG/autumn/airplane/autumn_0000039.jpg" : "001.Black_footed_Albatross/Black_Footed_Albatross_0046_18.jpg";
      }

      const res = await fetch(targetEndpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      }).catch(() => null);

      if (currentReqId !== requestIdRef.current) {
        // Discard superseded responses to prevent race conditions
        return;
      }

      if (!res) {
        throw new Error("FastAPI backend is offline (http://localhost:8000). Please start uvicorn backend.");
      }

      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(errJson.detail || `Server returned HTTP ${res.status}`);
      }

      const json: GradCAMResult = await res.json();
      if (currentReqId === requestIdRef.current) {
        setData(json);
      }
    } catch (err: unknown) {
      if (currentReqId === requestIdRef.current) {
        const msg = err instanceof Error ? err.message : "Failed to generate Grad-CAM.";
        setError(msg);
        setData(null);
      }
    } finally {
      if (currentReqId === requestIdRef.current) {
        setLoading(false);
      }
    }
  };

  useEffect(() => {
    if (paramFilename && activeImage.isHydrated && paramFilename !== activeImage.datasetFilename && activeImage.imageType !== "custom") {
      setDatasetImage(paramFilename, paramId || "WB-SELECTED", paramSplit || "test");
    }
  }, [paramFilename, paramId, paramSplit, activeImage.isHydrated, activeImage.datasetFilename, activeImage.imageType]);

  useEffect(() => {
    if (!activeImage.isHydrated) return;

    // Prevent firing a request with stale datasetFilename if URL param indicates another specimen is being loaded
    if (paramFilename && activeImage.datasetFilename !== paramFilename && activeImage.imageType !== "custom") {
      return;
    }

    if (activeImage.customBase64 || activeImage.datasetFilename) {
      fetchGradCAM();
    }
  }, [
    activeDataset,
    activeImage.isHydrated,
    activeImage.displayUrl,
    activeImage.imageType,
    activeImage.datasetFilename,
    targetClass,
    modelType,
    paramFilename,
  ]);

  // Active single-model data selection with strict matching verification
  const isDataMatching = Boolean(
    data && (
      activeImage.imageType === "custom" ||
      (data.filename && (data.filename.includes(activeImage.datasetFilename) || activeImage.datasetFilename.includes(data.filename)))
    )
  );

  const activeModelGradCAM: SingleModelGradCAM | null = (isDataMatching && data)
    ? data.comparison && data.comparison[modelType]
      ? data.comparison[modelType]
      : {
          modelType: data.modelType || modelType,
          modelName: data.modelName || (modelType === "fusion" ? "ResNet-50 + EfficientNet-B0 Fusion" : modelType === "corrected" ? "Corrected ResNet-50 (Group DRO)" : "Baseline ResNet-50 (ERM)"),
          targetClass: data.targetClass,
          predictedClass: data.predictedClass,
          prediction: data.prediction,
          confidence: data.confidence,
          probabilities: data.probabilities,
          overlayUrl: data.overlayUrl,
          heatmapUrl: data.heatmapUrl,
          foregroundAttentionPct: data.foregroundAttentionPct,
          backgroundLeakagePct: data.backgroundLeakagePct,
          checkpointLoaded: data.checkpointLoaded,
          activeCheckpoint: data.activeCheckpoint,
          layer: data.layer,
          humanExplanation: data.humanExplanation || `The model predicted ${data.predictedClass} with ${(data.confidence * 100).toFixed(1)}% confidence.`
        }
    : null;

  return (
    <div className="min-h-screen bg-[#F7F4EC] text-[#1E2022] font-sans antialiased selection:bg-[#D96B6B]/20 selection:text-[#B84E4E] flex relative overflow-hidden">
      
      {/* Background Ambient Orbs */}
      <div className="ambient-orb-coral w-[550px] h-[550px] top-[100px] left-[200px] opacity-25 pointer-events-none -z-10" />
      <div className="ambient-orb-amber w-[500px] h-[500px] top-[600px] right-[50px] opacity-20 pointer-events-none -z-10" />
      <div className="ambient-orb-cyan w-[450px] h-[450px] bottom-[100px] left-[350px] opacity-20 pointer-events-none -z-10" />

      {/* Hidden File Input for Custom Upload */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        onChange={handleFileUpload}
        className="hidden"
      />

      {/* =========================================================================
          LEFT SIDEBAR
          ========================================================================= */}
      <aside className="w-64 shrink-0 real-glass-board border-r border-white/70 min-h-screen flex flex-col justify-between p-5 relative z-20">
        <div>
          {/* Brand Logo */}
          <div className="flex items-center justify-between pb-6 mb-6 border-b border-[#EAE3D5]">
            <Link href="/" className="flex items-center gap-2.5 group">
              <div className="w-8 h-8 rounded-lg bg-[#25333A] flex items-center justify-center shadow-xs">
                <div className="w-3.5 h-3.5 rounded bg-[#D96B6B] transform rotate-45 transition-transform group-hover:scale-110" />
              </div>
              <div className="flex flex-col">
                <span className="font-editorial text-base tracking-wider font-bold text-[#1E292E] uppercase">
                  DeepSpur
                </span>
                <span className="text-[8.5px] tracking-widest text-[#8A8A85] uppercase -mt-0.5 font-mono">
                  EXPLAINABLE AI
                </span>
              </div>
            </Link>
            <span className="text-[10px] font-mono px-2 py-0.5 rounded-md real-glass-subcard text-[#717A7E] font-semibold">
              v1.5
            </span>
          </div>

          {/* Navigation Menu */}
          <div className="space-y-6 text-xs">
            {/* Group 1: Overview & Data */}
            <div>
              <span className="text-[10px] font-mono font-bold tracking-wider text-[#989FA3] uppercase block mb-2 px-2">
                OVERVIEW & DATA
              </span>
              <nav className="space-y-1">
                <Link
                  href="/dashboard"
                  className="flex items-center gap-2.5 px-3 py-2 rounded-xl text-[#5F6568] hover:bg-white/60 hover:text-[#1E292E] transition-colors"
                >
                  <Activity className="w-4 h-4 text-[#7A8287]" />
                  <span>Dashboard</span>
                </Link>

                <Link
                  href="/dataset-explorer"
                  className="flex items-center justify-between px-3 py-2 rounded-xl text-[#5F6568] hover:bg-white/60 hover:text-[#1E292E] transition-colors"
                >
                  <div className="flex items-center gap-2.5">
                    <Database className="w-4 h-4 text-[#7A8287]" />
                    <span>Dataset Explorer</span>
                  </div>
                  <span className="text-[10px] font-mono text-[#8C9397] bg-black/5 px-1.5 py-0.5 rounded">
                    11,788
                  </span>
                </Link>

                <Link
                  href="/image-analysis"
                  className="flex items-center gap-2.5 px-3 py-2 rounded-xl text-[#5F6568] hover:bg-white/60 hover:text-[#1E292E] transition-colors"
                >
                  <Eye className="w-4 h-4 text-[#7A8287]" />
                  <span>Image Analysis</span>
                </Link>
              </nav>
            </div>

            {/* Group 2: Explainability & Audit */}
            <div>
              <span className="text-[10px] font-mono font-bold tracking-wider text-[#989FA3] uppercase block mb-2 px-2">
                EXPLAINABILITY & AUDIT
              </span>
              <nav className="space-y-1">
                <div className="flex items-center gap-2.5 px-3 py-2 rounded-xl bg-[#D96B6B] text-white font-medium shadow-sm cursor-pointer">
                  <Layers className="w-4 h-4 text-white" />
                  <span>Grad-CAM Studio</span>
                </div>

                <Link
                  href="/shortcut-detection"
                  className="flex items-center justify-between px-3 py-2 rounded-xl text-[#5F6568] hover:bg-white/60 hover:text-[#1E292E] transition-colors"
                >
                  <div className="flex items-center gap-2.5">
                    <ShieldAlert className="w-4 h-4 text-[#7A8287]" />
                    <span>Shortcut Detection</span>
                  </div>
                  <span className="w-2 h-2 rounded-full bg-[#D96B6B]" />
                </Link>

                <Link
                  href="/perturbation-testing"
                  className="flex items-center gap-2.5 px-3 py-2 rounded-xl text-[#5F6568] hover:bg-white/60 hover:text-[#1E292E] transition-colors"
                >
                  <Shuffle className="w-4 h-4 text-[#7A8287]" />
                  <span>Perturbation Testing</span>
                </Link>
              </nav>
            </div>

            {/* Group 3: Engineering & Evaluation */}
            <div>
              <span className="text-[10px] font-mono font-bold tracking-wider text-[#989FA3] uppercase block mb-2 px-2">
                ENGINEERING & EVALUATION
              </span>
              <nav className="space-y-1">
                <Link
                  href="/corrective-training"
                  className="flex items-center justify-between px-3 py-2 rounded-xl text-[#5F6568] hover:bg-white/60 hover:text-[#1E292E] transition-colors"
                >
                  <div className="flex items-center gap-2.5">
                    <Sliders className="w-4 h-4 text-[#7A8287]" />
                    <span>Corrective Training</span>
                  </div>
                  <span className="w-2 h-2 rounded-full bg-amber-400" />
                </Link>

                <Link
                  href="/model-evaluation"
                  className="flex items-center gap-2.5 px-3 py-2 rounded-xl text-[#5F6568] hover:bg-white/60 hover:text-[#1E292E] transition-colors"
                >
                  <BarChart3 className="w-4 h-4 text-[#7A8287]" />
                  <span>Model Evaluation</span>
                </Link>

                <Link
                  href="/results-reports"
                  className="flex items-center gap-2.5 px-3 py-2 rounded-xl text-[#5F6568] hover:bg-white/60 hover:text-[#1E292E] transition-colors"
                >
                  <FileText className="w-4 h-4 text-[#7A8287]" />
                  <span>Results & Reports</span>
                </Link>
              </nav>
            </div>

            {/* Group 4: System */}
            <div>
              <span className="text-[10px] font-mono font-bold tracking-wider text-[#989FA3] uppercase block mb-2 px-2">
                SYSTEM
              </span>
              <nav className="space-y-1">
                <Link 
                  href="/about-project"
                  className="flex items-center gap-2.5 px-3 py-2 rounded-xl text-[#5F6568] hover:bg-white/60 hover:text-[#1E292E] transition-colors"
                >
                  <Compass className="w-4 h-4 text-[#7A8287]" />
                  <span>About Project</span>
                </Link>
                <Link 
                  href="/"
                  className="flex items-center gap-2.5 px-3 py-2 rounded-xl text-[#5F6568] hover:bg-white/60 hover:text-[#1E292E] transition-colors"
                >
                  <ArrowLeft className="w-4 h-4 text-[#7A8287]" />
                  <span>Landing Page</span>
                </Link>
              </nav>
            </div>
          </div>
        </div>

        {/* Bottom Active Model Subcard */}
        <div className="real-glass-subcard rounded-2xl p-3.5 border border-white/80 bg-white/70 shadow-xs mt-6">
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-[10px] font-mono uppercase text-[#737C81] font-semibold">
              ACTIVE MODEL
            </span>
            <span className={`text-[9px] font-mono px-1.5 py-0.5 rounded font-bold ${
              modelType === "fusion"
                ? "bg-indigo-100 text-indigo-800"
                : modelType === "corrected"
                  ? "bg-emerald-100 text-emerald-800"
                  : "bg-cyan-100 text-cyan-800"
            }`}>
              {modelType === "fusion" ? "DUAL-STREAM" : modelType === "corrected" ? "DRO WEIGHTS" : "CUDA:0"}
            </span>
          </div>
          <div className="text-xs font-bold text-[#1E292E]">
            {modelType === "fusion"
              ? "ResNet50 + EffNet Fusion"
              : modelType === "corrected"
                ? "ResNet-50 (Corrected DRO)"
                : "ResNet-50 v1.5 (Baseline)"}
          </div>
          <div className="text-[11px] text-[#717A7E] mb-2 font-mono">
            {modelType === "fusion"
              ? "Dual-Backbone Feature Head"
              : modelType === "corrected"
                ? "Group-Balanced Robust Model"
                : "Waterbirds (ERM Baseline)"}
          </div>
          
          <div className="pt-2 border-t border-[#EAE3D5] flex items-center justify-between text-xs font-mono">
            <span className="text-[#838B90] text-[11px]">Worst-Group Acc</span>
            <strong className={`font-bold ${
              modelType === "fusion"
                ? "text-indigo-700"
                : modelType === "corrected"
                  ? "text-emerald-700"
                  : "text-[#D96B6B]"
            }`}>
              {modelType === "fusion" ? "67.24%" : modelType === "corrected" ? "64.8%" : "63.5%"}
            </strong>
          </div>
        </div>
      </aside>

      {/* =========================================================================
          MAIN WORKSPACE
          ========================================================================= */}
      <div className="flex-1 flex flex-col min-h-screen overflow-y-auto">
        
        {/* Top Header / Telemetry Bar */}
        <header className="px-8 py-4.5 real-glass-subcard border-b border-white/60 bg-white/40 flex items-center justify-between gap-4 sticky top-0 z-30 backdrop-blur-md">
          <div className="flex items-center gap-2 text-xs font-mono text-[#788186]">
            <Link href="/dashboard" className="hover:text-[#1E292E] transition">Dashboard</Link>
            <span>/</span>
            <Link href="/image-analysis" className="hover:text-[#1E292E] transition">Image Analysis</Link>
            <span>/</span>
            <span className="text-[#1E292E] font-semibold">Grad-CAM Studio</span>
            <span>/</span>
            <span className="text-[#D96B6B] font-bold">{activeImage.specimenId}</span>
          </div>

          <div className="flex items-center gap-3 text-xs font-mono">
            {/* Dataset Selector Toggle */}
            <div className="flex items-center gap-1 p-1 bg-black/5 rounded-full border border-[#EAE3D5]">
              <button
                onClick={() => {
                  setActiveDataset("waterbirds");
                  setDatasetImage("001.Black_footed_Albatross/Black_Footed_Albatross_0046_18.jpg", "WB-0001", "test");
                }}
                className={`px-3 py-1 rounded-full text-[11px] font-mono font-medium transition cursor-pointer ${
                  activeDataset === "waterbirds"
                    ? "bg-white text-[#1E292E] shadow-xs font-bold"
                    : "text-[#788186] hover:text-[#1E292E]"
                }`}
              >
                Waterbirds
              </button>
              <button
                onClick={() => {
                  setActiveDataset("nico_plus");
                  setDatasetImage("data/NICO_DG/autumn/airplane/autumn_0000039.jpg", "NICO-01", "test");
                }}
                className={`px-3 py-1 rounded-full text-[11px] font-mono font-medium transition cursor-pointer flex items-center gap-1.5 ${
                  activeDataset === "nico_plus"
                    ? "bg-[#1E292E] text-white shadow-xs font-bold"
                    : "text-[#788186] hover:text-[#1E292E]"
                }`}
              >
                <span>NICO++</span>
                <span className="text-[9px] px-1.5 py-0.2 bg-[#D96B6B] text-white rounded-full font-bold">NEW</span>
              </button>
            </div>

            <div className="real-glass-pill px-3 py-1.5 rounded-full flex items-center gap-2 text-[#4A555B] bg-white/70">
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
              <span>PyTorch 2.1</span>
            </div>

            <button
              onClick={() => fileInputRef.current?.click()}
              className="real-glass-pill px-3 py-1.5 rounded-full hover:bg-white text-[#1E292E] transition flex items-center gap-1.5 cursor-pointer font-semibold"
            >
              <UploadCloud className="w-3.5 h-3.5 text-[#D96B6B]" />
              <span>Upload Bird Photo</span>
            </button>

            <button
              onClick={() => fetchGradCAM()}
              disabled={loading}
              title="Recompute gradients"
              className="real-glass-pill p-2 rounded-full hover:bg-white text-[#4A555B] transition cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin text-[#D96B6B]" : ""}`} />
            </button>
          </div>
        </header>

        {/* Studio Body */}
        <main className="p-8 max-w-7xl w-full mx-auto space-y-6">
          
          {/* Shared Active Specimen Banner (Keeps Image Analysis in sync!) */}
          <ActiveSpecimenBanner />

          {/* 1. Header Section & Specimen Quick Select */}
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-5">
            <div>
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-[#B84E4E] bg-[#FCEBEA] border border-[#F5CCCC] font-mono text-[11px] font-semibold tracking-wider uppercase mb-3">
                <span className="w-1.5 h-1.5 rounded-full bg-[#D96B6B] animate-ping" />
                <span>EXPLAINABLE AI • MODEL ATTENTION EXPLAINER</span>
              </div>
              <h1 className="font-editorial text-3xl sm:text-4xl lg:text-[40px] text-[#1E292E] font-bold leading-tight">
                Grad-CAM Visual Explainability Studio
              </h1>
              <p className="mt-1.5 text-sm text-[#616B70] leading-relaxed max-w-3xl">
                See exactly which parts of the image influenced the model&apos;s decision. Compare where Baseline ERM, Corrected Group DRO, and Dual-Stream Fusion focused their attention.
              </p>
            </div>

            {/* Inspected Specimen Pill & Direct Upload Action */}
            <div className="real-glass-card rounded-2xl p-4 border border-white/80 shadow-xs flex items-center gap-4 shrink-0">
              <div className="w-12 h-12 rounded-xl overflow-hidden relative border border-white/90 bg-[#EFECE4] shrink-0">
                {activeImage.displayUrl ? (
                  <img
                    src={activeImage.displayUrl}
                    alt={activeImage.specimenId}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-[10px] text-[#8C9397]">
                    Loading...
                  </div>
                )}
              </div>

              <div className="font-mono text-xs">
                <div className="text-[10px] text-[#8C9397] uppercase">INSPECTED SPECIMEN</div>
                <strong className="text-sm text-[#1E292E] block truncate max-w-[170px]">
                  {activeImage.imageType === "custom" ? (activeImage.customFileName || "Custom Upload") : activeImage.specimenId}
                </strong>
                <div className="text-[11px] text-[#D96B6B] font-semibold">
                  {activeModelGradCAM ? `${activeModelGradCAM.predictedClass} (${(activeModelGradCAM.confidence * 100).toFixed(1)}%)` : "Evaluating..."}
                </div>
              </div>
            </div>
          </div>

          {/* Quick Diagnostic Specimen Selector Bar */}
          <div className="real-glass-card rounded-2xl p-3.5 border border-white/80 bg-white/70 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs font-mono">
            <div className="flex items-center gap-2 text-[#788186] shrink-0">
              <Sparkles className="w-4 h-4 text-[#D96B6B]" />
              <span className="font-semibold text-[#1E292E]">Quick Specimens:</span>
            </div>

            <div className="flex items-center gap-2 overflow-x-auto pb-1 sm:pb-0 w-full">
              {(activeDataset === "nico_plus" ? NICO_PRESETS : GRADCAM_PRESETS).map((p) => {
                const isSelected = activeImage.datasetFilename === p.file || activeImage.specimenId === p.id;
                return (
                  <button
                    key={p.id}
                    onClick={() => setDatasetImage(p.file, p.id, "test")}
                    className={`px-3 py-1.5 rounded-xl border text-[11px] transition flex items-center gap-1.5 shrink-0 cursor-pointer ${
                      isSelected
                        ? "bg-[#25333A] text-white border-[#25333A] font-bold shadow-xs"
                        : "bg-white/80 hover:bg-white text-[#525B60] border-black/5"
                    }`}
                  >
                    <span>{p.id}</span>
                    <span className="text-[10px] opacity-75 hidden md:inline">{p.name.split(" ")[0]}</span>
                  </button>
                );
              })}

              <button
                onClick={() => fileInputRef.current?.click()}
                className="px-3 py-1.5 rounded-xl border border-dashed border-[#D96B6B] text-[#D96B6B] hover:bg-[#FCEBEA] transition text-[11px] font-semibold shrink-0 cursor-pointer flex items-center gap-1 ml-auto"
              >
                <UploadCloud className="w-3.5 h-3.5" />
                <span>Upload Custom</span>
              </button>
            </div>
          </div>

          {/* 2. Model Selection & Three-Model Comparison Toggle Bar */}
          <div className="real-glass-board rounded-2xl p-4 sm:p-5 shadow-xs border border-white/80 flex flex-wrap items-center justify-between gap-4 text-xs font-mono">
            <div className="flex flex-wrap items-center gap-3">
              
              <span className="text-[#8C9397] font-semibold uppercase text-[11px]">EVALUATION MODEL:</span>

              {/* 4-Way Model Selector Bar */}
              <div className="flex items-center bg-[#EAE4D7]/80 p-1 rounded-xl border border-black/5 shadow-xs flex-wrap gap-1">
                <button
                  onClick={() => {
                    setCompareAll(false);
                    setModelType("baseline");
                  }}
                  className={`px-3 py-1.5 rounded-lg transition cursor-pointer ${
                    !compareAll && modelType === "baseline"
                      ? "bg-[#25333A] text-white font-bold shadow-xs"
                      : "text-[#6E777C] hover:text-[#1E292E]"
                  }`}
                >
                  Baseline ResNet-50 (ERM)
                </button>

                <button
                  onClick={() => {
                    setCompareAll(false);
                    setModelType("corrected");
                  }}
                  className={`px-3 py-1.5 rounded-lg transition cursor-pointer ${
                    !compareAll && modelType === "corrected"
                      ? "bg-emerald-700 text-white font-bold shadow-xs"
                      : "text-[#6E777C] hover:text-[#1E292E]"
                  }`}
                >
                  Corrected ResNet-50 (Group DRO)
                </button>

                <button
                  onClick={() => {
                    setCompareAll(false);
                    setModelType("fusion");
                  }}
                  className={`px-3 py-1.5 rounded-lg transition cursor-pointer ${
                    !compareAll && modelType === "fusion"
                      ? "bg-indigo-700 text-white font-bold shadow-xs"
                      : "text-[#6E777C] hover:text-[#1E292E]"
                  }`}
                >
                  ResNet50 + EfficientNet-B0 Fusion
                </button>

                <button
                  onClick={() => setCompareAll(true)}
                  className={`px-3 py-1.5 rounded-lg transition flex items-center gap-1.5 cursor-pointer ${
                    compareAll
                      ? "bg-[#D96B6B] text-white font-bold shadow-xs"
                      : "text-[#8A4A4A] bg-[#FCEBEA]/60 hover:bg-[#FCEBEA]"
                  }`}
                >
                  <Scale className="w-3.5 h-3.5" />
                  <span>Compare All 3 Models</span>
                </button>
              </div>

              {/* Target Class Selection */}
              <div className="flex items-center gap-2 ml-2">
                <span className="text-[#8C9397]">CLASS FOCUS:</span>
                <select
                  value={targetClass === null ? "auto" : targetClass.toString()}
                  onChange={(e) => {
                    const val = e.target.value;
                    setTargetClass(val === "auto" ? null : parseInt(val, 10));
                  }}
                  className="real-glass-subcard px-3 py-1.5 rounded-lg bg-white/80 text-[#1E292E] border border-white/90 focus:outline-none cursor-pointer text-xs"
                >
                  <option value="auto">Auto (Predicted Class)</option>
                  {activeDataset === "nico_plus" ? (
                    NICO_CLASSES.map((cls, idx) => (
                      <option key={cls} value={idx}>
                        Class {idx} ({cls})
                      </option>
                    ))
                  ) : (
                    <>
                      <option value="0">Class 0 (Landbird)</option>
                      <option value="1">Class 1 (Waterbird)</option>
                    </>
                  )}
                </select>
              </div>
            </div>

            <Magnet padding={25} magnetStrength={3} scale={1.03}>
              <button
                onClick={() => fetchGradCAM()}
                disabled={loading}
                className="px-4 py-2 rounded-xl text-xs font-mono font-medium text-white bg-[#D96B6B] hover:bg-[#C95858] shadow-[0_4px_14px_rgba(217,107,107,0.3)] transition cursor-pointer flex items-center gap-2"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
                <span>Re-analyze Image</span>
              </button>
            </Magnet>
          </div>

          {/* Simple Color Guide & Heatmap Legend Bar */}
          <div className="real-glass-card rounded-2xl p-4 border border-white/80 bg-white/80 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-3">
              <span className="font-mono text-[11px] font-bold uppercase text-[#788186] shrink-0">
                Heatmap Color Guide:
              </span>
              <div className="flex items-center gap-4 text-xs font-mono">
                <span className="flex items-center gap-1.5">
                  <span className="w-3 h-3 rounded-full bg-[#E03131]" />
                  <strong className="text-[#1E292E]">Red / Warm</strong>: Strongest Attention (Heaviest Influence)
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="w-3 h-3 rounded-full bg-[#FCC419]" />
                  <span className="text-[#555E62]">Yellow: Moderate</span>
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="w-3 h-3 rounded-full bg-[#1971C2]" />
                  <span className="text-[#555E62]">Blue / Cool: Little / No Attention</span>
                </span>
              </div>
            </div>

            <div className="text-[11px] text-[#717A7E] font-mono">
              💡 <em>Note: Grad-CAM highlights attention areas, not biological bird outlines.</em>
            </div>
          </div>

          {/* Error Notice */}
          {error && (
            <div className="p-5 rounded-2xl real-glass-card border border-rose-200 bg-rose-50/60 flex items-center gap-3 text-xs text-rose-800 font-mono">
              <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0" />
              <div>
                <strong>Grad-CAM Error:</strong> {error}
                <div className="text-[11px] text-rose-600 mt-0.5">
                  Ensure the model checkpoint is loaded and FastAPI backend is running on <code>http://localhost:8000</code>.
                </div>
              </div>
            </div>
          )}

          {/* =====================================================================
              VIEW OPTION A: THREE-MODEL COMPARISON VIEW
              ===================================================================== */}
          {compareAll ? (
            <div className="space-y-6">
              
              {/* Comparison Header & Consensus Banner */}
              {data?.comparison?.agreement && (
                <div className={`p-4 rounded-2xl border text-xs font-mono shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                  data.comparison.agreement.allAgree
                    ? "bg-emerald-50/70 border-emerald-500/30 text-emerald-900"
                    : "bg-amber-50/70 border-amber-500/30 text-amber-900"
                }`}>
                  <div className="flex items-center gap-3">
                    <span className={`w-3 h-3 rounded-full ${data.comparison.agreement.allAgree ? "bg-emerald-500" : "bg-amber-500"} shrink-0`} />
                    <div>
                      <strong className="text-sm block">
                        {data.comparison.agreement.summary}
                      </strong>
                      <p className="text-[11px] opacity-90 leading-relaxed mt-0.5">
                        {data.comparison.agreement.differences}
                      </p>
                    </div>
                  </div>

                  <span className={`px-2.5 py-1 rounded-lg font-bold text-[10px] uppercase shrink-0 border ${
                    data.comparison.agreement.allAgree
                      ? "bg-emerald-100 text-emerald-800 border-emerald-300"
                      : "bg-amber-100 text-amber-800 border-amber-300"
                  }`}>
                    {data.comparison.agreement.allAgree ? "Full Agreement" : "Model Disagreement"}
                  </span>
                </div>
              )}

              {/* 3-Column Comparative Visualizer */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                
                {/* 1. Baseline ResNet-50 */}
                {(() => {
                  const bData = data?.comparison?.baseline;
                  return (
                    <div className="real-glass-board rounded-3xl p-5 border border-white/80 space-y-4 shadow-sm flex flex-col justify-between">
                      <div>
                        <div className="flex items-center justify-between pb-3 border-b border-[#EAE3D5] text-xs font-mono">
                          <div>
                            <span className="text-[10px] text-[#8C9397] uppercase block font-semibold">MODEL 1 (ERM)</span>
                            <strong className="text-sm text-[#1E292E]">Baseline ResNet-50</strong>
                          </div>
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-black/5 text-[#555E62]">
                            layer4.2.conv3
                          </span>
                        </div>

                        {/* Image Overlay */}
                        <div className="mt-3 aspect-square rounded-2xl overflow-hidden relative bg-[#EFECE4] border border-[#EAE3D5] flex items-center justify-center">
                          {loading ? (
                            <RefreshCw className="w-6 h-6 text-[#D96B6B] animate-spin" />
                          ) : bData?.overlayUrl ? (
                            <img
                              src={bData.overlayUrl}
                              alt="Baseline Grad-CAM Overlay"
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <span className="text-xs font-mono text-[#8C9397]">Overlay loading...</span>
                          )}

                          {bData && (
                            <div className="absolute top-2.5 left-2.5 right-2.5 px-2.5 py-1 rounded-xl bg-black/75 backdrop-blur-md text-[10px] font-mono text-white flex justify-between items-center">
                              <span>Predicted: <strong>{bData.predictedClass}</strong></span>
                              <span className="text-emerald-400 font-bold">{(bData.confidence * 100).toFixed(1)}%</span>
                            </div>
                          )}
                        </div>

                        {/* Attention Breakdown Meter */}
                        {bData && (
                          <div className="mt-4 space-y-2">
                            <div className="flex justify-between text-[11px] font-mono">
                              <span className="text-emerald-700 font-bold">Avian Focus: {bData.foregroundAttentionPct}%</span>
                              <span className="text-[#D96B6B] font-bold">Background: {bData.backgroundLeakagePct}%</span>
                            </div>
                            <div className="w-full h-2 rounded-full bg-[#EAE3D5] overflow-hidden flex">
                              <div className="bg-emerald-500 h-full" style={{ width: `${bData.foregroundAttentionPct}%` }} />
                              <div className="bg-[#D96B6B] h-full" style={{ width: `${bData.backgroundLeakagePct}%` }} />
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Human-Friendly Model Explanation */}
                      {bData && (
                        <div className="p-3 rounded-xl bg-white/70 border border-black/5 text-xs text-[#525B60] leading-relaxed">
                          <p>{bData.humanExplanation}</p>
                        </div>
                      )}
                    </div>
                  );
                })()}

                {/* 2. Corrected ResNet-50 */}
                {(() => {
                  const cData = data?.comparison?.corrected;
                  return (
                    <div className="real-glass-board rounded-3xl p-5 border border-emerald-500/30 bg-emerald-50/20 space-y-4 shadow-sm flex flex-col justify-between">
                      <div>
                        <div className="flex items-center justify-between pb-3 border-b border-[#EAE3D5] text-xs font-mono">
                          <div>
                            <span className="text-[10px] text-emerald-700 uppercase block font-semibold">MODEL 2 (DRO)</span>
                            <strong className="text-sm text-[#1E292E]">Corrected ResNet-50</strong>
                          </div>
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-100 text-emerald-800">
                            Group DRO
                          </span>
                        </div>

                        {/* Image Overlay */}
                        <div className="mt-3 aspect-square rounded-2xl overflow-hidden relative bg-[#EFECE4] border border-[#EAE3D5] flex items-center justify-center">
                          {loading ? (
                            <RefreshCw className="w-6 h-6 text-emerald-700 animate-spin" />
                          ) : cData?.overlayUrl ? (
                            <img
                              src={cData.overlayUrl}
                              alt="Corrected Grad-CAM Overlay"
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <span className="text-xs font-mono text-[#8C9397]">Overlay loading...</span>
                          )}

                          {cData && (
                            <div className="absolute top-2.5 left-2.5 right-2.5 px-2.5 py-1 rounded-xl bg-black/75 backdrop-blur-md text-[10px] font-mono text-white flex justify-between items-center">
                              <span>Predicted: <strong>{cData.predictedClass}</strong></span>
                              <span className="text-emerald-400 font-bold">{(cData.confidence * 100).toFixed(1)}%</span>
                            </div>
                          )}
                        </div>

                        {/* Attention Breakdown Meter */}
                        {cData && (
                          <div className="mt-4 space-y-2">
                            <div className="flex justify-between text-[11px] font-mono">
                              <span className="text-emerald-700 font-bold">Avian Focus: {cData.foregroundAttentionPct}%</span>
                              <span className="text-[#D96B6B] font-bold">Background: {cData.backgroundLeakagePct}%</span>
                            </div>
                            <div className="w-full h-2 rounded-full bg-[#EAE3D5] overflow-hidden flex">
                              <div className="bg-emerald-500 h-full" style={{ width: `${cData.foregroundAttentionPct}%` }} />
                              <div className="bg-[#D96B6B] h-full" style={{ width: `${cData.backgroundLeakagePct}%` }} />
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Human-Friendly Model Explanation */}
                      {cData && (
                        <div className="p-3 rounded-xl bg-white/70 border border-emerald-500/20 text-xs text-[#525B60] leading-relaxed">
                          <p>{cData.humanExplanation}</p>
                        </div>
                      )}
                    </div>
                  );
                })()}

                {/* 3. ResNet-50 + EfficientNet-B0 Fusion */}
                {(() => {
                  const fData = data?.comparison?.fusion;
                  return (
                    <div className="real-glass-board rounded-3xl p-5 border border-indigo-500/30 bg-indigo-50/20 space-y-4 shadow-sm flex flex-col justify-between">
                      <div>
                        <div className="flex items-center justify-between pb-3 border-b border-[#EAE3D5] text-xs font-mono">
                          <div>
                            <span className="text-[10px] text-indigo-700 uppercase block font-semibold">MODEL 3 (FUSION)</span>
                            <strong className="text-sm text-[#1E292E]">ResNet50 + EffNet Fusion</strong>
                          </div>
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-indigo-100 text-indigo-800">
                            Dual-Stream
                          </span>
                        </div>

                        {/* Image Overlay */}
                        <div className="mt-3 aspect-square rounded-2xl overflow-hidden relative bg-[#EFECE4] border border-[#EAE3D5] flex items-center justify-center">
                          {loading ? (
                            <RefreshCw className="w-6 h-6 text-indigo-700 animate-spin" />
                          ) : fData?.overlayUrl ? (
                            <img
                              src={fData.overlayUrl}
                              alt="Fusion Grad-CAM Overlay"
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <span className="text-xs font-mono text-[#8C9397]">Overlay loading...</span>
                          )}

                          {fData && (
                            <div className="absolute top-2.5 left-2.5 right-2.5 px-2.5 py-1 rounded-xl bg-black/75 backdrop-blur-md text-[10px] font-mono text-white flex justify-between items-center">
                              <span>Predicted: <strong>{fData.predictedClass}</strong></span>
                              <span className="text-emerald-400 font-bold">{(fData.confidence * 100).toFixed(1)}%</span>
                            </div>
                          )}
                        </div>

                        {/* Attention Breakdown Meter */}
                        {fData && (
                          <div className="mt-4 space-y-2">
                            <div className="flex justify-between text-[11px] font-mono">
                              <span className="text-emerald-700 font-bold">Avian Focus: {fData.foregroundAttentionPct}%</span>
                              <span className="text-[#D96B6B] font-bold">Background: {fData.backgroundLeakagePct}%</span>
                            </div>
                            <div className="w-full h-2 rounded-full bg-[#EAE3D5] overflow-hidden flex">
                              <div className="bg-emerald-500 h-full" style={{ width: `${fData.foregroundAttentionPct}%` }} />
                              <div className="bg-[#D96B6B] h-full" style={{ width: `${fData.backgroundLeakagePct}%` }} />
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Human-Friendly Model Explanation */}
                      {fData && (
                        <div className="p-3 rounded-xl bg-white/70 border border-indigo-500/20 text-xs text-[#525B60] leading-relaxed">
                          <p>{fData.humanExplanation}</p>
                        </div>
                      )}
                    </div>
                  );
                })()}

              </div>

              {/* Shared Reference Row: Original Bird Image & DeepLabV3 Bird Outline */}
              <div className="real-glass-card rounded-3xl p-6 border border-white/80 space-y-4">
                <div className="flex items-center justify-between pb-2 border-b border-[#EAE3D5]">
                  <h3 className="font-editorial text-lg font-bold text-[#1E292E] flex items-center gap-2">
                    <span>Input Reference &amp; Avian Silhouette Ground Truth</span>
                  </h3>
                  <span className="text-xs font-mono text-[#788186]">
                    Same image evaluated through all 3 model architectures
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 max-w-2xl mx-auto">
                  {/* Original Image */}
                  <div className="space-y-2">
                    <span className="font-mono text-xs font-semibold text-[#1E292E] block text-center">
                      1. Original Bird Photo
                    </span>
                    <div className="aspect-square rounded-2xl overflow-hidden bg-[#EFECE4] border border-[#EAE3D5]">
                      <img
                        src={data?.originalUrl || activeImage.displayUrl}
                        alt="Original Bird Specimen"
                        className="w-full h-full object-cover"
                      />
                    </div>
                  </div>

                  {/* DeepLabV3 Bird Outline Mask */}
                  <div className="space-y-2">
                    <span className="font-mono text-xs font-semibold text-[#1E292E] block text-center">
                      2. Bird Outline (DeepLabV3 Segmentation)
                    </span>
                    <div className="aspect-square rounded-2xl overflow-hidden bg-[#1E292E] border border-[#EAE3D5] flex items-center justify-center">
                      {data?.maskUrl ? (
                        <img
                          src={data.maskUrl}
                          alt="Avian Silhouette Mask"
                          className="w-full h-full object-contain"
                        />
                      ) : (
                        <span className="text-xs font-mono text-white/60">Segmentation mask unavailable</span>
                      )}
                    </div>
                  </div>
                </div>
              </div>

            </div>
          ) : (
            /* =====================================================================
                VIEW OPTION B: SINGLE-MODEL VISUALIZATION STUDIO
                ===================================================================== */
            <div className="space-y-6">
              
              {/* Main Visualizer Board */}
              <div className="real-glass-board rounded-3xl p-6 sm:p-8 shadow-md border border-white/80 space-y-6">
                
                {/* View Switcher Tabs & Alpha Slider */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-[#EAE3D5]">
                  <div className="flex items-center gap-1.5 p-1 rounded-xl real-glass-subcard bg-black/5 font-mono text-xs">
                    <button
                      onClick={() => setViewMode("quad")}
                      className={`px-3 py-1.5 rounded-lg transition cursor-pointer ${
                        viewMode === "quad" ? "bg-[#D96B6B] text-white font-bold shadow-xs" : "text-[#5F6568] hover:text-[#1E292E]"
                      }`}
                    >
                      Side-by-Side (4-View)
                    </button>

                    <button
                      onClick={() => setViewMode("specimen")}
                      className={`px-3 py-1.5 rounded-lg transition cursor-pointer ${
                        viewMode === "specimen" ? "bg-[#D96B6B] text-white font-bold shadow-xs" : "text-[#5F6568] hover:text-[#1E292E]"
                      }`}
                    >
                      Original Image
                    </button>

                    <button
                      onClick={() => setViewMode("mask")}
                      className={`px-3 py-1.5 rounded-lg transition cursor-pointer ${
                        viewMode === "mask" ? "bg-[#D96B6B] text-white font-bold shadow-xs" : "text-[#5F6568] hover:text-[#1E292E]"
                      }`}
                    >
                      Bird Mask
                    </button>

                    <button
                      onClick={() => setViewMode("saliency")}
                      className={`px-3 py-1.5 rounded-lg transition cursor-pointer ${
                        viewMode === "saliency" ? "bg-[#D96B6B] text-white font-bold shadow-xs" : "text-[#5F6568] hover:text-[#1E292E]"
                      }`}
                    >
                      Heatmap
                    </button>

                    <button
                      onClick={() => setViewMode("composite")}
                      className={`px-3 py-1.5 rounded-lg transition cursor-pointer ${
                        viewMode === "composite" ? "bg-[#D96B6B] text-white font-bold shadow-xs" : "text-[#5F6568] hover:text-[#1E292E]"
                      }`}
                    >
                      Composite
                    </button>
                  </div>

                  {/* Alpha Blend Slider */}
                  <div className="flex items-center gap-3 font-mono text-xs">
                    <span className="text-[#8C9397]">OVERLAY BLEND:</span>
                    <input
                      type="range"
                      min="20"
                      max="100"
                      value={alphaBlend}
                      onChange={(e) => setAlphaBlend(parseInt(e.target.value, 10))}
                      className="w-28 accent-[#D96B6B] cursor-pointer"
                    />
                    <span className="text-[#1E292E] font-bold w-10">{alphaBlend}%</span>
                  </div>
                </div>

                {/* 4-Card Quad Matrix Display */}
                {viewMode === "quad" && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
                    
                    {/* 1. Complete Original Image */}
                    <div className="real-glass-card rounded-2xl p-4 border border-white/80 space-y-3 flex flex-col justify-between shadow-xs">
                      <div>
                        <div className="flex items-center justify-between text-xs font-mono mb-2">
                          <span className="font-bold text-[#1E292E]">1. Original Bird Photo</span>
                          <span className="text-[10px] text-[#8C9397] bg-black/5 px-2 py-0.5 rounded">RGB (224×224)</span>
                        </div>

                        <div className="w-full aspect-square rounded-xl overflow-hidden relative bg-[#EFECE4] border border-[#EAE3D5]">
                          {activeImage.displayUrl ? (
                            <img
                              src={activeImage.displayUrl}
                              alt="Complete Original Specimen"
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center text-xs font-mono text-[#8C9397]">
                              Loading...
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="pt-2 border-t border-[#EAE3D5] text-[11px] font-mono text-[#788186] flex justify-between">
                        <span>Specimen Photo</span>
                        <span className="text-[#1E292E] font-semibold">{activeModelGradCAM?.predictedClass || "Evaluating..."}</span>
                      </div>
                    </div>

                    {/* 2. DeepLabV3 Bird Segmentation Mask */}
                    <div className="real-glass-card rounded-2xl p-4 border border-white/80 space-y-3 flex flex-col justify-between shadow-xs">
                      <div>
                        <div className="flex items-center justify-between text-xs font-mono mb-2">
                          <span className="font-bold text-[#1E292E]">2. Avian Silhouette Outline</span>
                          <span className="text-[10px] text-[#D96B6B] bg-[#D96B6B]/10 px-2 py-0.5 rounded font-bold">DeepLabV3</span>
                        </div>

                        <div className="w-full aspect-square rounded-xl overflow-hidden relative bg-[#1E292E] border border-[#EAE3D5] flex items-center justify-center">
                          {loading ? (
                            <RefreshCw className="w-6 h-6 text-[#D96B6B] animate-spin" />
                          ) : data?.maskUrl ? (
                            <img
                              src={data.maskUrl}
                              alt="Avian Segmentation Mask"
                              className="w-full h-full object-contain"
                            />
                          ) : (
                            <span className="text-xs font-mono text-white/60">Mask generating...</span>
                          )}
                        </div>
                      </div>

                      <div className="pt-2 border-t border-[#EAE3D5] text-[11px] font-mono text-[#788186] flex justify-between">
                        <span>Biological Boundary</span>
                        <span className="text-emerald-700 font-bold">Avian Anatomy</span>
                      </div>
                    </div>

                    {/* 3. Grad-CAM Spatial Heatmap */}
                    <div className="real-glass-card rounded-2xl p-4 border border-white/80 space-y-3 flex flex-col justify-between shadow-xs">
                      <div>
                        <div className="flex items-center justify-between text-xs font-mono mb-2">
                          <span className="font-bold text-[#1E292E]">3. Attention Heatmap</span>
                          <span className="text-[10px] text-[#D96B6B] bg-[#FCEBEA] px-2 py-0.5 rounded font-bold">Grad-CAM</span>
                        </div>

                        <div className="w-full aspect-square rounded-xl overflow-hidden relative bg-black border border-[#EAE3D5] flex items-center justify-center">
                          {loading ? (
                            <div className="flex flex-col items-center gap-2">
                              <RefreshCw className="w-6 h-6 text-[#D96B6B] animate-spin" />
                              <span className="text-xs font-mono text-white/80">Computing Gradients...</span>
                            </div>
                          ) : activeModelGradCAM?.heatmapUrl ? (
                            <img
                              src={activeModelGradCAM.heatmapUrl}
                              alt="Grad-CAM Heatmap"
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <span className="text-xs font-mono text-white/60">Heatmap unavailable</span>
                          )}

                          {/* Intensity color scale bar */}
                          <div className="absolute bottom-2 left-2 right-2 px-2 py-1 rounded bg-black/75 backdrop-blur-md text-[9px] font-mono text-white flex justify-between">
                            <span>0.0 (Cool)</span>
                            <span>0.5 (Mid)</span>
                            <span className="text-[#D96B6B] font-bold">1.0 (Peak Focus)</span>
                          </div>
                        </div>
                      </div>

                      <div className="pt-2 border-t border-[#EAE3D5] text-[11px] font-mono text-[#788186] flex justify-between">
                        <span>Model: {modelType === "fusion" ? "Fusion" : modelType === "corrected" ? "DRO" : "ERM"}</span>
                        <span>Layer: {activeModelGradCAM?.layer ? activeModelGradCAM.layer.split(" ")[0] : "layer4"}</span>
                      </div>
                    </div>

                    {/* 4. Alpha-Composite Blend */}
                    <div className="real-glass-card rounded-2xl p-4 border border-white/80 space-y-3 flex flex-col justify-between shadow-xs">
                      <div>
                        <div className="flex items-center justify-between text-xs font-mono mb-2">
                          <span className="font-bold text-[#1E292E]">4. Highlighted Image</span>
                          <span className="text-[10px] text-cyan-800 bg-cyan-100 px-2 py-0.5 rounded font-bold">α = {alphaBlend}%</span>
                        </div>

                        <div className="w-full aspect-square rounded-xl overflow-hidden relative bg-[#EFECE4] border border-[#EAE3D5] flex items-center justify-center">
                          {loading ? (
                            <RefreshCw className="w-6 h-6 text-[#D96B6B] animate-spin" />
                          ) : activeModelGradCAM?.overlayUrl ? (
                            <img
                              src={activeModelGradCAM.overlayUrl}
                              alt="Composite Overlay"
                              className="w-full h-full object-cover"
                              style={{ opacity: alphaBlend / 100 }}
                            />
                          ) : (
                            <span className="text-xs font-mono text-[#788186]">Overlay unavailable</span>
                          )}

                          {activeModelGradCAM && (
                            <div className="absolute top-2 left-2 right-2 px-2.5 py-1 rounded bg-black/75 backdrop-blur-md text-[10px] font-mono text-white flex items-center justify-between">
                              <span className="flex items-center gap-1.5">
                                <span className="w-2 h-2 rounded-full bg-cyan-400" />
                                <span>Prediction</span>
                              </span>
                              <span className="font-bold text-cyan-300">
                                {activeModelGradCAM.predictedClass} ({(activeModelGradCAM.confidence * 100).toFixed(1)}%)
                              </span>
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="pt-2 border-t border-[#EAE3D5] text-[11px] font-mono text-[#788186] flex justify-between">
                        <span>Avian Focus: {activeModelGradCAM ? `${activeModelGradCAM.foregroundAttentionPct}%` : "..."}</span>
                        <span className="text-[#D96B6B] font-bold">
                          {activeModelGradCAM && activeModelGradCAM.backgroundLeakagePct >= 40 ? "Spurious Leakage" : "Robust Focus"}
                        </span>
                      </div>
                    </div>

                  </div>
                )}

                {/* Single Expanded Views (when toggled via tabs) */}
                {viewMode === "specimen" && (
                  <div className="max-w-md mx-auto aspect-square rounded-2xl overflow-hidden relative bg-[#EFECE4] border-2 border-white shadow-md">
                    <img
                      src={data?.originalUrl || activeImage.displayUrl}
                      alt="Complete Original Specimen"
                      className="w-full h-full object-cover"
                    />
                  </div>
                )}

                {viewMode === "mask" && (
                  <div className="max-w-md mx-auto aspect-square rounded-2xl overflow-hidden relative bg-[#1E292E] border-2 border-white shadow-md flex items-center justify-center">
                    {data?.maskUrl ? (
                      <img
                        src={data.maskUrl}
                        alt="Avian Segmentation Mask"
                        className="w-full h-full object-contain"
                      />
                    ) : (
                      <span className="text-xs font-mono text-white/60">Mask generating...</span>
                    )}
                  </div>
                )}

                {viewMode === "saliency" && activeModelGradCAM?.heatmapUrl && (
                  <div className="max-w-md mx-auto aspect-square rounded-2xl overflow-hidden relative bg-black border-2 border-white shadow-md">
                    <img
                      src={activeModelGradCAM.heatmapUrl}
                      alt="Grad-CAM Heatmap"
                      className="w-full h-full object-cover"
                    />
                  </div>
                )}

                {viewMode === "composite" && activeModelGradCAM?.overlayUrl && (
                  <div className="max-w-md mx-auto aspect-square rounded-2xl overflow-hidden relative bg-[#EFECE4] border-2 border-white shadow-md">
                    <img
                      src={activeModelGradCAM.overlayUrl}
                      alt="Alpha Composite Blend"
                      className="w-full h-full object-cover"
                      style={{ opacity: alphaBlend / 100 }}
                    />
                  </div>
                )}

              </div>

              {/* 3. Plain-English Human Explanation Card */}
              {activeModelGradCAM && (
                <div className="real-glass-card rounded-2xl p-5 border border-emerald-500/30 bg-emerald-50/20 shadow-xs space-y-3">
                  <div className="flex items-center gap-2 pb-2 border-b border-emerald-900/10">
                    <Sparkles className="w-4 h-4 text-emerald-800 shrink-0" />
                    <h3 className="font-editorial text-base font-bold text-[#1E292E]">
                      What the Model Saw (Plain-English Summary)
                    </h3>
                  </div>

                  <p className="text-sm text-[#2E383D] leading-relaxed">
                    {activeModelGradCAM.humanExplanation}
                  </p>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 text-xs font-mono">
                    <div className="p-2.5 rounded-xl bg-white/80 border border-black/5">
                      <span className="text-[10px] text-[#788186] uppercase block">PREDICTION</span>
                      <strong className="text-[#1E292E] text-sm">{activeModelGradCAM.predictedClass}</strong>
                      <span className="text-[11px] text-emerald-700 font-bold block mt-0.5">
                        {(activeModelGradCAM.confidence * 100).toFixed(1)}% confidence
                      </span>
                    </div>

                    <div className="p-2.5 rounded-xl bg-white/80 border border-black/5">
                      <span className="text-[10px] text-[#788186] uppercase block">AVIAN SILHOUETTE FOCUS</span>
                      <strong className="text-emerald-800 text-sm">{activeModelGradCAM.foregroundAttentionPct}%</strong>
                      <span className="text-[10px] text-[#788186] block mt-0.5">Inside true bird boundary</span>
                    </div>

                    <div className="p-2.5 rounded-xl bg-white/80 border border-black/5">
                      <span className="text-[10px] text-[#788186] uppercase block">BACKGROUND ATTENTION</span>
                      <strong className={`text-sm ${activeModelGradCAM.backgroundLeakagePct >= 40 ? "text-[#D96B6B]" : "text-emerald-700"}`}>
                        {activeModelGradCAM.backgroundLeakagePct}%
                      </strong>
                      <span className="text-[10px] text-[#788186] block mt-0.5">Environmental habitat cue</span>
                    </div>
                  </div>
                </div>
              )}

              {/* 4. Attention Metrics Row */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
                
                {/* Metric 1: Foreground Avian Attribution */}
                <div className="real-glass-card rounded-2xl p-5 shadow-xs border border-white/80 space-y-2">
                  <div className="flex items-center justify-between text-[11px] font-mono text-[#788186]">
                    <span className="uppercase font-semibold">AVIAN ANATOMY FOCUS</span>
                    <span className="bg-emerald-500/10 text-emerald-700 px-2 py-0.5 rounded text-[10px] font-bold">DeepLabV3 Mask</span>
                  </div>
                  <h3 className="font-editorial text-lg font-bold text-[#1E292E]">
                    Silhouette Attention
                  </h3>
                  <div className="flex items-baseline gap-2">
                    <span className="text-3xl font-mono font-bold text-[#1E292E]">
                      {activeModelGradCAM ? `${activeModelGradCAM.foregroundAttentionPct}%` : "..."}
                    </span>
                    <span className="text-xs font-mono text-[#717A7F]">of active gradient</span>
                  </div>
                  <p className="text-xs text-[#6A7378] leading-relaxed pt-1">
                    Proportion of model attention localizing within the genuine avian anatomical mask.
                  </p>
                </div>

                {/* Metric 2: Background Leakage */}
                <div className="real-glass-card rounded-2xl p-5 shadow-xs border border-white/80 space-y-2 border-t-2 border-t-[#D96B6B]">
                  <div className="flex items-center justify-between text-[11px] font-mono text-[#D96B6B]">
                    <span className="uppercase font-semibold flex items-center gap-1.5">
                      <span className="w-1.5 h-1.5 rounded-full bg-[#D96B6B] animate-pulse" />
                      BACKGROUND ATTENTION
                    </span>
                    <span className="bg-[#FCEBEA] text-[#C45252] px-2 py-0.5 rounded text-[10px] font-bold">SPURIOUS CUE</span>
                  </div>
                  <h3 className="font-editorial text-lg font-bold text-[#1E292E]">
                    Background Terrain Focus
                  </h3>
                  <div className="flex items-baseline gap-2">
                    <span className="text-3xl font-mono font-bold text-[#D96B6B]">
                      {activeModelGradCAM ? `${activeModelGradCAM.backgroundLeakagePct}%` : "..."}
                    </span>
                    <span className="text-xs font-mono text-[#788186]">
                      of active gradient
                    </span>
                  </div>
                  <p className="text-xs text-[#6A7378] leading-relaxed pt-1">
                    Attention allocated to environmental background textures (water or forest terrain).
                  </p>
                </div>

                {/* Metric 3: Model Architecture & Target */}
                <div className="real-glass-card rounded-2xl p-5 shadow-xs border border-white/80 space-y-2">
                  <div className="flex items-center justify-between text-[11px] font-mono text-[#788186]">
                    <span className="uppercase font-semibold">MODEL ARCHITECTURE</span>
                    <span className="bg-black/5 text-[#1E292E] px-2 py-0.5 rounded text-[10px] font-bold">
                      {activeModelGradCAM?.layer ? activeModelGradCAM.layer.split(" ")[0] : "layer4"}
                    </span>
                  </div>
                  <h3 className="font-editorial text-lg font-bold text-[#1E292E]">
                    {modelType === "fusion"
                      ? "ResNet50 + EffNet Fusion"
                      : modelType === "corrected"
                        ? "Corrected ResNet-50 (DRO)"
                        : "Baseline ResNet-50 (ERM)"}
                  </h3>
                  <div className="flex items-baseline gap-2">
                    <span className="text-3xl font-mono font-bold text-[#1E292E]">
                      {activeModelGradCAM ? `${(activeModelGradCAM.confidence * 100).toFixed(1)}%` : "..."}
                    </span>
                    <span className="text-xs font-mono text-[#717A7F]">
                      confidence ({activeModelGradCAM ? activeModelGradCAM.predictedClass : "..."})
                    </span>
                  </div>
                  <p className="text-xs text-[#6A7378] leading-relaxed pt-1">
                    Target class: {activeModelGradCAM ? (activeDataset === "nico_plus" ? (NICO_CLASSES[activeModelGradCAM.targetClass] || activeModelGradCAM.predictedClass) : (activeModelGradCAM.targetClass === 0 ? "Landbird" : "Waterbird")) : "Auto"}.
                  </p>
                </div>

              </div>

            </div>
          )}

          {/* 5. Crucial User-Friendly Epistemic Note */}
          <div className="real-glass-card rounded-2xl p-4.5 border border-amber-500/30 bg-amber-50/30 flex items-start gap-3.5 shadow-xs">
            <div className="w-8 h-8 rounded-xl bg-amber-100 flex items-center justify-center shrink-0 text-amber-800 mt-0.5">
              <Info className="w-4 h-4" />
            </div>
            <div className="space-y-1 text-xs text-[#525B60] leading-relaxed">
              <strong className="text-sm font-editorial text-[#1E292E] block">
                Important Note on AI Explanations
              </strong>
              <p className="text-[#3A4347] font-medium">
                This highlight helps us understand which image areas influenced the model. It does not prove that those areas caused the prediction.
              </p>
              <p className="text-[11px] text-[#6A7378]">
                Grad-CAM computes localized gradient activations (L_Grad-CAM = ReLU(∑ α_k A^k)). To test whether background reliance is causally decisive, test background interventions in Image Analysis or Shortcut Detection.
              </p>
            </div>
          </div>

          {/* Navigation Action Footer */}
          <div className="pt-4 flex flex-col sm:flex-row items-center justify-between gap-4">
            <div className="text-xs font-mono text-[#788186]">
              Specimen <strong>#{activeImage.specimenId}</strong> Attribution Ready • Synced with Image Analysis
            </div>

            <div className="flex items-center gap-3">
              <Link
                href="/shortcut-detection"
                className="real-glass-pill px-4 py-2.5 rounded-xl text-xs font-mono text-[#1E292E] hover:bg-white transition cursor-pointer flex items-center gap-1.5"
              >
                <span>Send to Shortcut Detection</span>
                <ArrowUpRight className="w-3.5 h-3.5 text-[#5A6367]" />
              </Link>

              <Magnet padding={30} magnetStrength={3} scale={1.03}>
                <Link
                  href={activeImage.imageType === "custom" ? "/image-analysis" : `/image-analysis?filename=${encodeURIComponent(activeImage.datasetFilename || "")}&id=${activeImage.specimenId}&split=${activeImage.datasetSplit || "test"}`}
                  className="px-5 py-2.5 rounded-xl text-xs font-mono font-medium text-white bg-[#D96B6B] hover:bg-[#C95858] shadow-[0_6px_18px_rgba(217,107,107,0.3)] transition cursor-pointer flex items-center gap-2"
                >
                  <span>Return to Analysis Workbench</span>
                  <ArrowUpRight className="w-4 h-4 text-white" />
                </Link>
              </Magnet>
            </div>
          </div>

        </main>

      </div>
    </div>
  );
}

export default function GradCAMPage() {
  return (
    <Suspense fallback={
      <div className="min-h-screen bg-[#F7F4EC] flex items-center justify-center font-mono text-xs text-[#788186]">
        Loading Grad-CAM Studio...
      </div>
    }>
      <GradCAMContent />
    </Suspense>
  );
}
