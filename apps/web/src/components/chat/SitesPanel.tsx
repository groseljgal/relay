import type { ScopedThreadRef } from "@t3tools/contracts";
import { useGT } from "gt-react";
import { ArrowLeftIcon, RotateCwIcon, SquareArrowOutUpRightIcon, XIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { acquireDesktopTab, withDesktopTab } from "../../browser/desktopTabLifetime";
import { usePreviewWebviewConfig } from "../../browser/previewWebviewConfigState";
import { useOpenInSystemBrowser } from "../../browser/useOpenInSystemBrowser";
import { useStableCallback } from "../../hooks/useStableCallback";
import { cn } from "../../lib/utils";
import { useSitesPanelStore } from "../../sitesPanelStore";
import { previewBridge } from "../preview/previewBridge";
import { PreviewPanelShell } from "../preview/PreviewPanelShell";
import { useAttachAnnotation } from "../preview/useAttachAnnotation";
import { Button } from "../ui/button";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { Sheet, SheetHeader, SheetPopup, SheetTitle } from "../ui/sheet";
import { TOOL_ICON, type ToolsProject, useProjectTools } from "./ProjectLinks";

interface Page {
  readonly id: string;
  readonly url: string;
}

/** Pages stay loaded behind the one on show; past this many, the one opened longest ago goes. */
const MAX_LOADED_PAGES = 6;

/**
 * The project's own sites beside the chat, apart from the previews in the right panel. Its pages
 * share the browser's sign-ins, and no agent drives them.
 */
export function SitesPanel({
  threadRef,
  project,
  sheet,
  rightPanelOpen,
}: {
  readonly threadRef: ScopedThreadRef;
  readonly project: ToolsProject;
  /** Over the chat, where the window is too narrow for both. */
  readonly sheet: boolean;
  readonly rightPanelOpen: boolean;
}) {
  const gt = useGT();
  const { tool: shown, show } = useSitesPanelStore();
  const { key, tools } = useProjectTools(threadRef.environmentId, project);
  const openInSystemBrowser = useOpenInSystemBrowser(threadRef.environmentId);
  const attachAnnotation = useAttachAnnotation(threadRef);
  const site = tools.find(({ name }) => name === shown) ?? null;
  const current: Page | null = site && { id: `site:${site.name}:${key}`, url: site.url };
  const [pages, setPages] = useState<ReadonlyArray<Page>>([]);
  if (current && !pages.some((page) => page.id === current.id && page.url === current.url))
    setPages([...pages.filter(({ id }) => id !== current.id), current].slice(-MAX_LOADED_PAGES));
  // Named through the closing animation, after `shown` is already gone.
  const [lastId, setLastId] = useState<string | null>(null);
  if (current && current.id !== lastId) setLastId(current.id);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- gives way when a shortcut, an agent or a link opens the right panel, whichever did it
  useEffect(() => {
    if (rightPanelOpen) show(null);
  }, [rightPanelOpen, show]);

  const onAttach = useStableCallback(
    async (event: Parameters<Parameters<NonNullable<typeof previewBridge>["onAttach"]>[0]>[0]) => {
      const page = pages.find(
        ({ id }) => webviewOf(id)?.getWebContentsId() === event.webContentsId,
      );
      if (!page) return;
      const picked =
        event.annotation ?? (await previewBridge?.pickElement(page.id))?.annotation ?? null;
      if (picked) await attachAnnotation(picked);
    },
  );
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- listens for the desktop's right-click menu, which adds a page to the chat
  useEffect(() => previewBridge?.onAttach((event) => void onAttach(event)), [onAttach]);

  if (pages.length === 0) return null;
  const run = (action: (id: string) => Promise<void> | undefined) => () => {
    if (lastId !== null) void action(lastId)?.catch(() => undefined);
  };
  const content = (
    // Escape in the panel's own bar; a page keeps the key for itself.
    <div
      className="flex min-h-0 flex-1 flex-col"
      onKeyDown={(event) => {
        if (event.key !== "Escape" || event.defaultPrevented) return;
        event.stopPropagation();
        show(null);
      }}
    >
      <div className="drag-region flex h-(--workspace-topbar-height) shrink-0 items-center gap-1 px-2">
        {tools.map(({ name }) => {
          const Icon = TOOL_ICON[name];
          return (
            <Button
              key={name}
              size="sm"
              variant={name === shown ? "secondary" : "ghost-muted"}
              aria-pressed={name === shown}
              onClick={() => show(name)}
            >
              <Icon aria-hidden />
              <span className="@max-lg/sites:hidden">{name}</span>
            </Button>
          );
        })}
        <div className="ms-auto flex items-center gap-0.5">
          <PanelButton label={gt`Back`} onClick={run((id) => previewBridge?.goBack(id))}>
            <ArrowLeftIcon aria-hidden />
          </PanelButton>
          <PanelButton label={gt`Reload`} onClick={run((id) => previewBridge?.refresh(id))}>
            <RotateCwIcon aria-hidden />
          </PanelButton>
          <PanelButton
            label={gt`Open in your browser`}
            onClick={() => {
              const url = lastId === null ? null : (webviewOf(lastId)?.getURL() ?? site?.url);
              if (url) void openInSystemBrowser(url);
            }}
          >
            <SquareArrowOutUpRightIcon aria-hidden />
          </PanelButton>
          <PanelButton label={gt`Close`} onClick={() => show(null)}>
            <XIcon aria-hidden />
          </PanelButton>
        </div>
      </div>
      <div className="relative min-h-0 flex-1 overflow-clip">
        {pages.map((page) => (
          <SitePage
            key={`${page.id}:${page.url}`}
            page={page}
            environmentId={threadRef.environmentId}
            shown={page.id === lastId}
          />
        ))}
      </div>
    </div>
  );
  return sheet ? (
    <Sheet open={site !== null} onOpenChange={(open) => open || show(null)}>
      <SheetPopup
        side="right"
        showCloseButton={false}
        keepMounted
        className="w-[min(92vw,45rem)] max-w-none"
      >
        <SheetHeader className="sr-only">
          <SheetTitle>{gt`Project sites`}</SheetTitle>
        </SheetHeader>
        {content}
      </SheetPopup>
    </Sheet>
  ) : (
    <PreviewPanelShell
      mode="inline"
      open={site !== null}
      widthStorageKey="relay:sites-panel-width"
      defaultWidth={720}
      workspaceArea
      workspaceLabel={gt`Project sites`}
    >
      {content}
    </PreviewPanelShell>
  );
}

function PanelButton({
  label,
  onClick,
  children,
}: {
  readonly label: string;
  readonly onClick: () => void;
  readonly children: React.ReactNode;
}) {
  return (
    <SharedTooltipTrigger
      label={label}
      side="bottom"
      render={<Button size="icon-sm" variant="ghost-muted" aria-label={label} onClick={onClick} />}
    >
      {children}
    </SharedTooltipTrigger>
  );
}

const webviewOf = (id: string) =>
  document.querySelector<Electron.WebviewTag>(`webview[data-site-page="${CSS.escape(id)}"]`);

function SitePage({
  page,
  environmentId,
  shown,
}: {
  readonly page: Page;
  readonly environmentId: ScopedThreadRef["environmentId"];
  readonly shown: boolean;
}) {
  const gt = useGT();
  const config = usePreviewWebviewConfig(environmentId);
  const ref = useRef<HTMLElement | null>(null);
  const { id } = page;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- registers this page with the desktop, which then handles its pop-ups, sign-in windows and history
  useEffect(() => {
    const webview = ref.current as Electron.WebviewTag | null;
    if (!webview || !config || !previewBridge) return;
    const bridge = previewBridge;
    let disposed = false;
    const lease = acquireDesktopTab(id);
    const register = () =>
      void lease.ready.then(() => {
        if (disposed) return;
        void bridge.registerWebview(id, webview.getWebContentsId());
        withDesktopTab(id, () => bridge.setShown(id, true));
      });
    webview.addEventListener("did-attach", register);
    // A link that asks for a new tab continues here: these pages have no tabs.
    const stopLinks = bridge.onOpenLink(({ tabId, url }) => {
      if (tabId === id) void bridge.navigate(id, url).catch(() => undefined);
    });
    return () => {
      disposed = true;
      stopLinks();
      webview.removeEventListener("did-attach", register);
      lease.release();
    };
  }, [config, id]);

  if (!config) return null;
  return (
    <webview
      ref={ref as never}
      // Electron needs allowpopups at attachment. React drops boolean values for unknown attributes.
      {...({ allowpopups: "true" } as unknown as { readonly allowpopups?: boolean })}
      src={page.url}
      partition={config.partition}
      webpreferences={config.webPreferences}
      {...(config.preloadUrl ? { preload: config.preloadUrl } : {})}
      data-site-page={id}
      aria-label={gt`Project site`}
      aria-hidden={shown ? undefined : true}
      className={cn(
        "absolute inset-0 flex bg-background transition-opacity duration-quick",
        !shown && "pointer-events-none opacity-0",
      )}
    />
  );
}
