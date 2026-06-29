import type { AgentRole, Project, TimelineStep } from "@monora/core";
import { useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { AgentPipelineView, type PipelineStepId } from "./AgentPipelineView";
import type { BranchSummary } from "./BranchMenu";
import { BenchmarkPanel } from "./BenchmarkPanel";
import { CanvasViewport, type CanvasViewMode } from "./CanvasViewport";
import { Composer } from "./Composer";
import { InspectorPanel } from "./InspectorPanel";
import { MetricsStrip, type AgentMetric } from "./MetricsStrip";
import { MonoraBackground } from "./MonoraBackground";
import { MonoraLogo } from "./MonoraLogo";
import { PipelineStatusBar } from "./PipelineStatusBar";
import { PreparingMessage } from "./PreparingMessage";
import { ProjectSidebar } from "./ProjectSidebar";
import { Scrubber } from "./Scrubber";
import { SettingsPanel } from "./SettingsPanel";
import { compressImageFile } from "../imageUtils";

type PipelineStepStatus = "idle" | "running" | "done" | "cached";

function idlePipelineState(): Record<PipelineStepId, PipelineStepStatus> {
  return {
    vision: "idle",
    architect: "idle",
    builder: "idle",
    verifier: "idle",
    preview: "idle",
  };
}

type ActivityLog = {
  id: string;
  time: string;
  level: "info" | "warn" | "error" | "success";
  message: string;
};

function logTime() {
  return new Date().toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

function pushLog(
  setter: (value: ActivityLog[] | ((prev: ActivityLog[]) => ActivityLog[])) => void,
  level: ActivityLog["level"],
  message: string,
) {
  setter((prev) => [
    { id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, time: logTime(), level, message },
    ...prev.slice(0, 79),
  ]);
}


function buildPreviewTarget(baseUrl: string, page: string, stepId: number): string {
  if (!baseUrl) return "";
  const pagePath = page !== "/" ? page : "";
  const base = baseUrl.endsWith("/") ? baseUrl.slice(0, -1) : baseUrl;
  const path = pagePath ? (pagePath.startsWith("/") ? pagePath : `/${pagePath}`) : "";
  const joined = `${base}${path}`;
  return `${joined}${joined.includes("?") ? "&" : "?"}_m=${stepId}`;
}

type GenerateResult = {
  stepId: number;
  label: string;
  branchedFrom?: number;
  receipts: Array<{
    role: AgentRole;
    latencyMs: number;
    reused: boolean;
    usage?: AgentMetric["usage"];
    timeInfo?: Record<string, unknown>;
  }>;
};

type FlightReceipt = {
  stepId: number;
  role: AgentRole;
  accepted: boolean;
  code: string;
  message: string;
  latencyMs?: number;
  stepLabel: string;
  createdAt: string;
};

type FlightEffect = {
  kind: string;
  role: string | null;
  reused: boolean;
  stepId: number;
};

async function createProject(name: string): Promise<Project> {
  const res = await fetch("/api/projects", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name }),
  });
  if (!res.ok) throw new Error("Failed to create project");
  return res.json();
}

async function fetchProjects(): Promise<Project[]> {
  const res = await fetch("/api/projects");
  if (!res.ok) throw new Error("Failed to load projects");
  const data = (await res.json()) as { projects: Project[] };
  return data.projects;
}

async function renameProjectApi(id: string, name: string): Promise<Project> {
  const res = await fetch(`/api/projects/${id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name }),
  });
  if (!res.ok) throw new Error("Failed to rename project");
  return res.json();
}

async function deleteProjectApi(id: string): Promise<void> {
  const res = await fetch(`/api/projects/${id}`, { method: "DELETE" });
  if (!res.ok) throw new Error("Failed to delete project");
}

async function fetchTimeline(projectId: string) {
  const res = await fetch(`/api/projects/${projectId}/timeline`);
  if (!res.ok) throw new Error("Failed to load timeline");
  return res.json() as Promise<{ timeline: TimelineStep[]; headStep: number }>;
}

async function fetchBranches(projectId: string) {
  const res = await fetch(`/api/projects/${projectId}/branches`);
  if (!res.ok) throw new Error("Failed to load branches");
  return res.json() as Promise<{ branches: BranchSummary[]; headStep: number }>;
}

async function activateBranch(projectId: string, headStepId: number) {
  const res = await fetch(`/api/projects/${projectId}/branches/${headStepId}/activate`, {
    method: "POST",
  });
  if (!res.ok) {
    const data = (await res.json()) as { error?: string };
    throw new Error(data.error ?? "Failed to switch branch");
  }
  return res.json() as Promise<{ headStep: number; timeline: TimelineStep[] }>;
}

async function fetchFlightRecorder(projectId: string, step?: number) {
  const q = step != null ? `?step=${step}` : "";
  const res = await fetch(`/api/projects/${projectId}/flight-recorder${q}`);
  if (!res.ok) return null;
  return res.json() as Promise<{ receipts: FlightReceipt[]; effects: FlightEffect[] }>;
}

export function Editor() {
  const [project, setProject] = useState<Project | null>(null);
  const [projects, setProjects] = useState<Project[]>([]);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [timeline, setTimeline] = useState<TimelineStep[]>([]);
  const [branches, setBranches] = useState<BranchSummary[]>([]);
  const [headStep, setHeadStep] = useState(0);
  const [viewStep, setViewStep] = useState(0);
  const [live, setLive] = useState(true);
  const [prompt, setPrompt] = useState("");
  const [imageData, setImageData] = useState<string | null>(null);
  const [generating, setGenerating] = useState(false);
  const [generatingPrompt, setGeneratingPrompt] = useState<string | null>(null);
  const [buildStatus, setBuildStatus] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [showInspector, setShowInspector] = useState(false);
  const [showBenchmark, setShowBenchmark] = useState(false);
  const [canvasView, setCanvasView] = useState<CanvasViewMode>("desktop");
  const [activityLogs, setActivityLogs] = useState<ActivityLog[]>([]);
  const [scrubLoading, setScrubLoading] = useState(false);
  const [flight, setFlight] = useState<{ receipts: FlightReceipt[]; effects: FlightEffect[] } | null>(
    null,
  );
  const [selectedNode, setSelectedNode] = useState<{ id: string; type: string } | null>(null);
  const [previewPage, setPreviewPage] = useState("/");
  const [displayPreviewUrl, setDisplayPreviewUrl] = useState<string | null>(null);
  const [pipelineActive, setPipelineActive] = useState(false);
  const [pipelineStepState, setPipelineStepState] = useState(idlePipelineState);
  const [previewReadyStepId, setPreviewReadyStepId] = useState<number | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [metrics, setMetrics] = useState<AgentMetric[]>([]);
  const [showMetrics, setShowMetrics] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const canvasInnerRef = useRef<HTMLDivElement>(null);
  const editorRef = useRef<HTMLDivElement>(null);
  const agentOverlayFrameRef = useRef<number | null>(null);
  const displayPreviewUrlRef = useRef<string | null>(null);
  const metricsTimer = useRef<number | null>(null);
  const [showAgentOverlay, setShowAgentOverlay] = useState(false);

  displayPreviewUrlRef.current = displayPreviewUrl;

  const safeViewIndex = Math.min(Math.max(viewStep, 0), Math.max(timeline.length - 1, 0));
  const currentStep = timeline[safeViewIndex];
  const previewStepId = live ? headStep : (currentStep?.id ?? headStep);
  const previewTransitioning = previewLoading || previewReadyStepId !== previewStepId;
  const branching = !live && currentStep?.id != null;
  const fromStepId = branching ? currentStep!.id : undefined;
  const canEditLayout = false;
  const isEmptyCanvas = !project || (timeline.length <= 1 && !displayPreviewUrl);

  const liveRef = useRef(live);
  liveRef.current = live;
  const generatingRef = useRef(generating);
  generatingRef.current = generating;
  const pipelineActiveRef = useRef(pipelineActive);
  pipelineActiveRef.current = pipelineActive;
  const pendingPreviewStepRef = useRef<number | null>(null);

  const isPipelineBusy = generating || pipelineActive;

  function activateCanvasBusyInstant() {
    canvasInnerRef.current?.classList.add("is-pipeline-busy");
    editorRef.current?.classList.add("is-pipeline-busy");
  }

  function deactivateCanvasBusyInstant() {
    canvasInnerRef.current?.classList.remove("is-pipeline-busy");
    editorRef.current?.classList.remove("is-pipeline-busy");
  }

  function clearAgentOverlayFrame() {
    if (agentOverlayFrameRef.current != null) {
      window.cancelAnimationFrame(agentOverlayFrameRef.current);
      agentOverlayFrameRef.current = null;
    }
  }

  function scheduleAgentOverlay() {
    clearAgentOverlayFrame();
    agentOverlayFrameRef.current = window.requestAnimationFrame(() => {
      agentOverlayFrameRef.current = null;
      setShowAgentOverlay(true);
    });
  }

  useEffect(() => {
    if (isPipelineBusy) return;
    deactivateCanvasBusyInstant();
    setShowAgentOverlay(false);
    clearAgentOverlayFrame();
  }, [isPipelineBusy]);

  const agentState = {
    vision: pipelineStepState.vision,
    architect: pipelineStepState.architect,
    builder: pipelineStepState.builder,
  };

  const refreshTimeline = useCallback(async (projectId: string, opts?: { snapToHead?: boolean }) => {
    const [data, branchData] = await Promise.all([
      fetchTimeline(projectId),
      fetchBranches(projectId).catch(() => ({ branches: [], headStep: 0 })),
    ]);
    setTimeline(data.timeline);
    setHeadStep(data.headStep);
    setBranches(branchData.branches);
    const lastIndex = Math.max(data.timeline.length - 1, 0);
    if (opts?.snapToHead ?? liveRef.current) {
      setLive(true);
      setViewStep(lastIndex);
    }
  }, []);

  const handleSwitchBranch = useCallback(
    async (headStepId: number) => {
      if (!project) return;
      setError(null);
      try {
        const data = await activateBranch(project.id, headStepId);
        setTimeline(data.timeline);
        setHeadStep(data.headStep);
        setLive(true);
        setViewStep(Math.max(data.timeline.length - 1, 0));
        setSelectedNode(null);
        const branchData = await fetchBranches(project.id);
        setBranches(branchData.branches);
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      }
    },
    [project],
  );

  const refreshFlight = useCallback(async (projectId: string, step?: number) => {
    const data = await fetchFlightRecorder(projectId, step);
    if (data) setFlight(data);
  }, []);

  const resetEditorState = useCallback(() => {
    setTimeline([]);
    setBranches([]);
    setHeadStep(0);
    setViewStep(0);
    setLive(true);
    setPrompt("");
    setImageData(null);
    setSelectedNode(null);
    setError(null);
    setFlight(null);
    setMetrics([]);
    setShowMetrics(false);
    setDisplayPreviewUrl(null);
    setPreviewReadyStepId(null);
    setPreviewLoading(false);
    setScrubLoading(false);
    setPipelineStepState(idlePipelineState());
    setPipelineActive(false);
    pendingPreviewStepRef.current = null;
  }, []);

  const loadProject = useCallback(
    async (p: Project) => {
      resetEditorState();
      setProject(p);
      await refreshTimeline(p.id, { snapToHead: true });
      await refreshFlight(p.id);
    },
    [resetEditorState, refreshTimeline, refreshFlight],
  );

  const refreshProjectList = useCallback(async () => {
    const list = await fetchProjects();
    setProjects(list);
    return list;
  }, []);

  useEffect(() => {
    if (!project) return;
    const source = new EventSource(`/api/projects/${project.id}/events`);
    source.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data) as {
          type: string;
          role?: AgentRole;
          latencyMs?: number;
          reused?: boolean;
          status?: string;
          attempt?: number;
          message?: string;
          stepId?: number;
        };
        if (data.type === "agent:start" && data.role) {
          setPipelineStepState((s) => {
            const order: PipelineStepId[] = ["vision", "architect", "builder", "verifier", "preview"];
            const next = { ...s };
            const idx = order.indexOf(data.role!);
            for (let i = 0; i < idx; i++) {
              const step = order[i]!;
              if (next[step] === "running") next[step] = "done";
            }
            next[data.role!] = "running";
            return next;
          });
          if (isEmptyCanvas) setShowMetrics(true);
          pushLog(setActivityLogs, "info", `${data.role} agent started`);
        }
        if (data.type === "agent:done" && data.role) {
          setPipelineStepState((s) => ({
            ...s,
            [data.role!]: data.reused ? "cached" : "done",
          }));
          if (data.role === "builder") {
            setPipelineStepState((s) => ({ ...s, verifier: "running" }));
          }
          if (data.latencyMs != null) {
            setMetrics((m) => [
              ...m.filter((x) => x.role !== data.role),
              { role: data.role!, ms: data.latencyMs!, reused: Boolean(data.reused) },
            ]);
            pushLog(
              setActivityLogs,
              "success",
              `${data.role} ${data.reused ? "cached" : "done"} (${data.latencyMs}ms)`,
            );
          }
        }
        if (data.type === "build:verify") {
          if (data.status === "building" || data.status === "fixing") {
            setPipelineStepState((s) => ({
              ...s,
              builder: s.builder === "running" ? "done" : s.builder,
              verifier: "running",
            }));
            setBuildStatus(
              data.status === "fixing"
                ? `Fixing build errors (attempt ${data.attempt ?? 1})…`
                : `Verifying build (attempt ${data.attempt ?? 1})…`,
            );
          }
          if (data.status === "passed") {
            setPipelineStepState((s) => ({ ...s, verifier: "done", preview: "running" }));
            setBuildStatus("Build passed — starting preview…");
          }
          if (data.status === "failed") {
            setBuildStatus(data.message?.slice(0, 120) ?? "Build verification failed");
          }
        }
        if (data.type === "preview:status") {
          if (data.status === "starting") {
            setPipelineStepState((s) => ({ ...s, verifier: "done", preview: "running" }));
            setBuildStatus("Starting preview server…");
          }
          if (data.status === "ready") {
            setPipelineStepState((s) => ({ ...s, preview: "done" }));
            setBuildStatus(null);
            if (pipelineActiveRef.current) {
              setPipelineActive(false);
              setGenerating(false);
              setPipelineStepState(idlePipelineState());
              setGeneratingPrompt(null);
            }
          }
          if (data.status === "failed") {
            setBuildStatus(data.message?.slice(0, 120) ?? "Preview failed to start");
          }
        }
        if (data.type === "step:created") {
          if (!generatingRef.current) {
            void refreshTimeline(project.id, { snapToHead: true });
          }
        }
      } catch {
        /* ignore malformed events */
      }
    };
    return () => source.close();
  }, [project?.id, refreshTimeline]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        let list = await fetchProjects();
        if (cancelled) return;
        if (list.length === 0) {
          const created = await createProject("Untitled App");
          if (cancelled) return;
          list = [created];
        }
        setProjects(list);
        await loadProject(list[0]!);
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [loadProject]);

  const handleSelectProject = useCallback(
    async (p: Project) => {
      if (p.id === project?.id) return;
      setError(null);
      try {
        await loadProject(p);
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      }
    },
    [project?.id, loadProject],
  );

  const handleCreateProject = useCallback(
    async (name = "Untitled App") => {
      setError(null);
      try {
        const created = await createProject(name);
        await refreshProjectList();
        await loadProject(created);
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      }
    },
    [loadProject, refreshProjectList],
  );

  const handleRenameProject = useCallback(
    async (id: string, name: string) => {
      setError(null);
      try {
        const updated = await renameProjectApi(id, name);
        setProjects((prev) => prev.map((p) => (p.id === id ? updated : p)));
        if (project?.id === id) setProject(updated);
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      }
    },
    [project?.id],
  );

  const handleDeleteProject = useCallback(
    async (id: string) => {
      setError(null);
      try {
        await deleteProjectApi(id);
        const list = await refreshProjectList();
        if (list.length === 0) {
          const created = await createProject("Untitled App");
          setProjects([created]);
          await loadProject(created);
          return;
        }
        if (project?.id === id) {
          await loadProject(list[0]!);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      }
    },
    [project?.id, loadProject, refreshProjectList],
  );

  useEffect(() => {
    if (!project || !showInspector) return;
    void refreshFlight(project.id, previewStepId);
  }, [project, showInspector, previewStepId, refreshFlight]);

  useEffect(() => {
    if (!project || (isEmptyCanvas && !generating && !pipelineActive)) {
      if (!generating && !pipelineActive) {
        setDisplayPreviewUrl(null);
        setPreviewReadyStepId(null);
        setScrubLoading(false);
        setPreviewLoading(false);
      }
      return;
    }

    if (generating && isEmptyCanvas) return;

    let cancelled = false;

    setPreviewLoading(true);
    setScrubLoading(true);
    setPreviewError(null);

    async function loadPreview(attempt = 0) {
      try {
        const res = await fetch(`/api/projects/${project!.id}/preview-info?step=${previewStepId}`);
        if (!res.ok) throw new Error("Preview unavailable");
        const info = (await res.json()) as {
          url: string;
          ready: boolean;
          stepId: number;
          starting?: boolean;
          error?: string;
        };

        if (cancelled) return;

        if (info.error && !info.ready && attempt >= 3) {
          setPreviewError(info.error);
          setPreviewLoading(false);
          setScrubLoading(false);
          return;
        }

        if (info.ready && info.stepId === previewStepId && info.url) {
          const url = buildPreviewTarget(info.url, previewPage, previewStepId);
          setDisplayPreviewUrl(url);
          setPreviewReadyStepId(previewStepId);
          setPreviewLoading(false);
          setScrubLoading(false);
          if (
            pipelineActiveRef.current &&
            (pendingPreviewStepRef.current == null || pendingPreviewStepRef.current === previewStepId)
          ) {
            pendingPreviewStepRef.current = null;
            setPipelineActive(false);
            setGenerating(false);
            setPipelineStepState(idlePipelineState());
            setBuildStatus(null);
            setGeneratingPrompt(null);
          }
        } else if (attempt < 60) {
          window.setTimeout(() => {
            if (!cancelled) void loadPreview(attempt + 1);
          }, info.starting ? 800 : 1000);
        } else {
          setPreviewLoading(false);
          setScrubLoading(false);
        }
      } catch (err) {
        if (cancelled) return;
        setPreviewError(err instanceof Error ? err.message : String(err));
        setPreviewLoading(false);
        setScrubLoading(false);
      }
    }

    void loadPreview();

    return () => {
      cancelled = true;
    };
  }, [project, previewStepId, previewPage, isEmptyCanvas, generating, pipelineActive]);

  /** Prewarm Next.js snapshots for adjacent timeline steps. */
  useEffect(() => {
    if (!project || isEmptyCanvas) return;
    const ids = [-1, 0, 1]
      .map((offset) => timeline[safeViewIndex + offset]?.id)
      .filter((id): id is number => id != null);
    if (ids.length === 0) return;
    void fetch(`/api/projects/${project.id}/preview/prewarm?steps=${ids.join(",")}`, { method: "POST" }).catch(
      () => undefined,
    );
  }, [project, timeline, safeViewIndex, isEmptyCanvas]);

  useEffect(() => {
    if (generating || metrics.length === 0) return;
    if (metricsTimer.current) window.clearTimeout(metricsTimer.current);
    metricsTimer.current = window.setTimeout(() => setShowMetrics(false), 12000);
    return () => {
      if (metricsTimer.current) window.clearTimeout(metricsTimer.current);
    };
  }, [generating, metrics]);

  const applyEdit = useCallback(
    async (payload: {
      reorder?: { nodeId: string; targetNodeId?: string; direction?: "up" | "down" };
      changes?: Array<{ type: "setProp"; nodeId: string; key: string; value: unknown }>;
    }) => {
      if (!project || !canEditLayout) return;
      setEditing(true);
      setError(null);
      try {
        const res = await fetch(`/api/projects/${project.id}/edit`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        const data = (await res.json()) as { error?: string };
        if (!res.ok) throw new Error(data.error ?? "Edit failed");
        await refreshTimeline(project.id, { snapToHead: true });
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setEditing(false);
      }
    },
    [project, canEditLayout, refreshTimeline],
  );

  useEffect(() => {
    function onMessage(event: MessageEvent) {
      const data = event.data as {
        source?: string;
        type?: string;
        nodeId?: string;
        nodeType?: string;
        targetNodeId?: string;
        direction?: "up" | "down";
        key?: string;
        value?: unknown;
        page?: string;
      };
      if (data?.source !== "monora-preview") return;

      if (data.type === "select" && data.nodeId) {
        setSelectedNode({ id: data.nodeId, type: data.nodeType ?? "unknown" });
      }
      if (data.type === "reorder" && data.nodeId && data.targetNodeId) {
        void applyEdit({ reorder: { nodeId: data.nodeId, targetNodeId: data.targetNodeId } });
      }
      if (data.type === "move" && data.nodeId && data.direction) {
        void applyEdit({ reorder: { nodeId: data.nodeId, direction: data.direction } });
      }
      if (data.type === "setProp" && data.nodeId && data.key) {
        void applyEdit({
          changes: [{ type: "setProp", nodeId: data.nodeId, key: data.key, value: data.value }],
        });
      }
      if (data.type === "navigate" && data.page) {
        setPreviewPage(data.page);
      }
    }
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [applyEdit]);

  function onImageSelect(file: File | null) {
    if (!file) {
      setImageData(null);
      return;
    }
    void compressImageFile(file)
      .then((dataUrl) => setImageData(dataUrl))
      .catch((err) => {
        setError(err instanceof Error ? err.message : "Could not read image");
        setImageData(null);
      });
  }

  async function executeGenerate(submittedPrompt: string, emptyCanvas: boolean) {
    if (!project) return;

    if (!emptyCanvas) scheduleAgentOverlay();
    setMetrics([]);
    if (emptyCanvas) setShowMetrics(true);

    try {
      const res = await fetch(`/api/projects/${project.id}/generate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: submittedPrompt,
          imageBase64: imageData ?? undefined,
          fromStep: fromStepId,
        }),
      });
      const data = (await res.json()) as GenerateResult & { error?: string };
      if (!res.ok) throw new Error(data.error ?? "Generation failed");

      const nextMetrics: AgentMetric[] = [];
      for (const receipt of data.receipts) {
        setPipelineStepState((s) => ({
          ...s,
          [receipt.role]: receipt.reused ? "cached" : "done",
        }));
        nextMetrics.push({
          role: receipt.role,
          ms: receipt.latencyMs,
          reused: receipt.reused,
          usage: receipt.usage,
          timeInfo: receipt.timeInfo,
        });
      }
      setMetrics(nextMetrics);

      setPipelineStepState((s) => ({
        ...s,
        vision: "done",
        architect: "done",
        builder: "done",
        verifier: "done",
        preview: "running",
      }));
      setBuildStatus("Loading preview…");

      pendingPreviewStepRef.current = data.stepId;
      await refreshTimeline(project.id, { snapToHead: true });
      await refreshFlight(project.id);
      pushLog(setActivityLogs, "success", `Step created: ${data.label}`);
    } catch (err) {
      setPrompt(submittedPrompt);
      setError(err instanceof Error ? err.message : String(err));
      setPipelineActive(false);
      setPipelineStepState(idlePipelineState());
      setGenerating(false);
      pendingPreviewStepRef.current = null;
      setGeneratingPrompt(null);
    }
  }

  function startPipelineState(submittedPrompt: string, emptyCanvas: boolean) {
    flushSync(() => {
      setPrompt("");
      setPreviewPage("/");
      setGenerating(true);
      setGeneratingPrompt(submittedPrompt);
      setPipelineActive(true);
      setBuildStatus(emptyCanvas ? "Starting agents…" : "Applying your changes…");
      setError(null);
      setPipelineStepState({ ...idlePipelineState(), vision: "running" });
      setShowAgentOverlay(emptyCanvas);
    });
  }

  async function handleGenerate(promptOverride?: string) {
    const submittedPrompt = (promptOverride ?? prompt).trim();
    if (!project || !submittedPrompt) return;

    const emptyCanvas = timeline.length <= 1 && !displayPreviewUrlRef.current;
    const isEdit = Boolean(displayPreviewUrlRef.current) || timeline.length > 1;

    if (isEdit) {
      activateCanvasBusyInstant();
      requestAnimationFrame(() => {
        startPipelineState(submittedPrompt, emptyCanvas);
        void executeGenerate(submittedPrompt, emptyCanvas);
      });
      return;
    }

    startPipelineState(submittedPrompt, emptyCanvas);
    void executeGenerate(submittedPrompt, emptyCanvas);
  }

  function handleScrub(index: number) {
    const clamped = Math.min(Math.max(index, 0), Math.max(timeline.length - 1, 0));
    setLive(false);
    setViewStep(clamped);
    setSelectedNode(null);
    setScrubLoading(true);
  }

  function handleLive() {
    const lastIndex = Math.max(timeline.length - 1, 0);
    setLive(true);
    setViewStep(lastIndex);
    setSelectedNode(null);
    setScrubLoading(false);
  }

  const generateLabel = isPipelineBusy
    ? buildStatus ?? "Updating…"
    : branching
      ? `Generate from step ${safeViewIndex + 1}`
      : "Generate";

  return (
    <div
      ref={editorRef}
      className="editor"
      data-live={live ? "true" : "false"}
      data-sidebar={sidebarCollapsed ? "collapsed" : "open"}
      data-inspector={showInspector ? "open" : "closed"}
    >
      <MonoraBackground />

      <div className="editor-body">
        <ProjectSidebar
          collapsed={sidebarCollapsed}
          project={project}
          projects={projects}
          onClose={() => setSidebarCollapsed(true)}
          onSelectProject={(p) => void handleSelectProject(p)}
          onCreateProject={(name) => void handleCreateProject(name)}
          onRenameProject={(id, name) => void handleRenameProject(id, name)}
          onDeleteProject={(id) => void handleDeleteProject(id)}
        />

        <div className="editor-main">
          <header className="editor-topbar">
            <div className="topbar-left">
              {sidebarCollapsed ? (
                <button
                  type="button"
                  className="icon-action sidebar-toggle"
                  aria-label="Show projects"
                  title="Projects"
                  onClick={() => setSidebarCollapsed(false)}
                >
                  <svg viewBox="0 0 20 20" aria-hidden="true">
                    <path d="M4 6h12M4 10h12M4 14h8" />
                  </svg>
                </button>
              ) : null}
              {sidebarCollapsed ? (
                <div className="editor-brand">
                  <MonoraLogo className="brand-logo" />
                </div>
              ) : null}
            </div>

            <MetricsStrip metrics={metrics} agentState={agentState} visible={showMetrics || isPipelineBusy} />

            <div className="topbar-actions">
              {editing ? <span className="topbar-pill">Saving…</span> : null}
              {canEditLayout && selectedNode ? (
                <span className="topbar-pill edit-pill" title={`${selectedNode.type} · ${selectedNode.id}`}>
                  Editing {selectedNode.type}
                </span>
              ) : null}
              <div className="view-toggle" role="group" aria-label="Canvas view">
                <button
                  type="button"
                  className={`view-toggle-btn${canvasView === "desktop" ? " is-active" : ""}`}
                  title="Desktop view"
                  aria-pressed={canvasView === "desktop"}
                  onClick={() => setCanvasView("desktop")}
                >
                  <svg viewBox="0 0 20 20" aria-hidden="true">
                    <rect x="2" y="4" width="16" height="11" rx="1.5" />
                    <path d="M7 17h6" />
                  </svg>
                </button>
                <button
                  type="button"
                  className={`view-toggle-btn${canvasView === "devices" ? " is-active" : ""}`}
                  title="Mobile & tablet view"
                  aria-pressed={canvasView === "devices"}
                  onClick={() => setCanvasView("devices")}
                >
                  <svg viewBox="0 0 20 20" aria-hidden="true">
                    <rect x="2" y="3" width="9" height="14" rx="1.5" />
                    <rect x="13" y="5" width="5" height="10" rx="1" />
                  </svg>
                </button>
              </div>
            </div>
          </header>

          {isPipelineBusy && !(generating && isEmptyCanvas) ? (
            <PipelineStatusBar
              stepState={pipelineStepState}
              buildStatus={buildStatus}
              promptHint={generatingPrompt ?? undefined}
            />
          ) : null}

          <section className="canvas" aria-label="App preview">
            <div
              ref={canvasInnerRef}
              className={`canvas-inner${isEmptyCanvas ? " canvas-inner--empty" : " canvas-inner--preview"}${!live ? " is-historical" : ""}${canvasView === "devices" ? " canvas-inner--devices" : ""}${isPipelineBusy ? " is-pipeline-busy" : ""}${previewLoading && !displayPreviewUrl ? " canvas-inner--awaiting-preview" : ""}${displayPreviewUrl && previewTransitioning ? " is-preview-stale" : ""}`}
            >
              {!project ? (
                <div className="canvas-empty">
                  <p className="empty-title">Loading…</p>
                </div>
              ) : generating && isEmptyCanvas ? (
                <AgentPipelineView
                  stepState={pipelineStepState}
                  buildStatus={buildStatus}
                  promptHint={generatingPrompt ?? undefined}
                />
              ) : isEmptyCanvas ? (
                <div className="canvas-empty">
                  <p className="empty-title">Describe your app to get started</p>
                  <p className="empty-subtitle">Type a prompt below — add a screenshot with + if you have one.</p>
                </div>
              ) : (
                <>
                  <div className="canvas-busy-veil" aria-hidden={!isPipelineBusy}>
                    <span className="canvas-busy-spinner" />
                  </div>
                  <div className="preview-scrub-shimmer" aria-hidden={!isPipelineBusy} />
                  {showAgentOverlay && isPipelineBusy ? (
                    <div className="agent-pipeline-overlay">
                      <AgentPipelineView
                        stepState={pipelineStepState}
                        buildStatus={buildStatus}
                        promptHint={generatingPrompt ?? undefined}
                      />
                    </div>
                  ) : null}
                  <PreparingMessage active={(previewLoading && !displayPreviewUrl) || (isPipelineBusy && !displayPreviewUrl)} />
                  {previewTransitioning ? <div className="preview-scrub-shimmer preview-scrub-shimmer--transition" aria-hidden="true" /> : null}
                  {previewError ? (
                    <div className="preview-loading preview-loading--warn">
                      <p>Preview unavailable: {previewError}</p>
                    </div>
                  ) : null}
                  <CanvasViewport
                    mode={canvasView}
                    previewUrl={displayPreviewUrl}
                    previewStepId={previewStepId}
                    iframeRef={iframeRef}
                  />
                </>
              )}
            </div>
          </section>

          {error ? (
            <div className="toast toast-error" role="alert">
              <span className="toast-body">{error}</span>
              <button
                type="button"
                className="toast-dismiss"
                aria-label="Dismiss"
                onClick={() => setError(null)}
              >
                ×
              </button>
            </div>
          ) : null}

          <section className="composer-wrap" aria-label="Command composer">
            {timeline.length > 1 ? (
              <Scrubber
                length={timeline.length}
                index={safeViewIndex}
                live={live}
                loading={scrubLoading}
                label={
                  live
                    ? `${currentStep?.label ?? "Latest"} · ${safeViewIndex + 1}/${timeline.length}`
                    : `${currentStep?.label ?? "Step"} · ${safeViewIndex + 1}/${timeline.length}`
                }
                onScrub={handleScrub}
                onLive={handleLive}
              />
            ) : null}

            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              hidden
              onChange={(e) => onImageSelect(e.target.files?.[0] ?? null)}
            />

            <Composer
              prompt={prompt}
              onPromptChange={setPrompt}
              onBeforeGenerate={() => {
                if (!project) return;
                if (displayPreviewUrlRef.current || timeline.length > 1) {
                  activateCanvasBusyInstant();
                }
              }}
              onGenerate={(text) => void handleGenerate(text)}
              generating={isPipelineBusy}
              hasImage={Boolean(imageData)}
              onUploadClick={() => fileRef.current?.click()}
              onRemoveImage={() => setImageData(null)}
              generateLabel={generateLabel}
              branches={branches}
              onSwitchBranch={(headStepId) => void handleSwitchBranch(headStepId)}
            />
          </section>
        </div>

        <InspectorPanel
          open={showInspector}
          projectId={project?.id ?? null}
          stepId={previewStepId}
          flight={flight}
          logs={activityLogs}
          onClose={() => setShowInspector(false)}
          onOpenSettings={() => setShowSettings(true)}
        />

        {!showInspector ? (
          <div className="editor-top-right-actions">
            <button
              type="button"
              className={`icon-action${showBenchmark ? " active" : ""}`}
              aria-label="Benchmark"
              title="Benchmark"
              onClick={() => setShowBenchmark(true)}
            >
              <svg viewBox="0 0 20 20" aria-hidden="true">
                <path d="M4 14V6M10 14V4M16 14v-5" />
              </svg>
            </button>
            <button
              type="button"
              className="icon-action inspector-toggle-fab"
              aria-label="Open inspector"
              title="Inspector"
              onClick={() => setShowInspector(true)}
            >
              <svg viewBox="0 0 20 20" aria-hidden="true">
                <path d="M4 10h12M10 4v12" />
                <circle cx="10" cy="10" r="7.5" />
              </svg>
            </button>
          </div>
        ) : null}
      </div>

      <BenchmarkPanel open={showBenchmark} onClose={() => setShowBenchmark(false)} />

      {showSettings ? (
        <div className="modal-backdrop" onClick={() => setShowSettings(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <SettingsPanel compact onClose={() => setShowSettings(false)} />
          </div>
        </div>
      ) : null}
    </div>
  );
}
