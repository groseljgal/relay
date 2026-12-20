import type { ScopedThreadRef } from "@t3tools/contracts";
import { useRouter } from "@tanstack/react-router";
import { useGT } from "gt-react";
import {
  ArrowLeftIcon,
  EllipsisIcon,
  GlobeIcon,
  MessageSquareIcon,
  PencilIcon,
  RotateCwIcon,
  XIcon,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { canOpenLinksInApp } from "../../browser/browserLinkTarget";
import { acquireDesktopTab, withDesktopTab } from "../../browser/desktopTabLifetime";
import { usePreviewWebviewConfig } from "../../browser/previewWebviewConfigState";
import { useOpenInSystemBrowser } from "../../browser/useOpenInSystemBrowser";
import { usePreviewPanelInlineSize } from "../../hooks/usePreviewPanelInlineSize";
import { RESIZABLE_WIDTH_PROPERTY } from "../../hooks/useResizableWidth";
import { useStableCallback } from "../../hooks/useStableCallback";
import { cn } from "../../lib/utils";
import { rightPanelHostRef, useRightPanelStore } from "../../rightPanelStore";
import { useSitesPageStore } from "../../sitesPageStore";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { COLLAPSED_SIDEBAR_TITLEBAR_INSET_CLASS } from "../../workspaceTitlebar";
import { previewBridge } from "../preview/previewBridge";
import { RightPanelResizeHandle } from "../preview/RightPanelResizeHandle";
import { useAttachAnnotation } from "../preview/useAttachAnnotation";
import type { Icon } from "../Icons";
import { Button } from "../ui/button";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "../ui/menu";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { isAppModalPage } from "../sidebar/mainAppLocation";
import { TOOL_ICON, ToolAddressDialog, type ToolsProject, useProjectTools } from "./ProjectLinks";
import type { ProjectTool, ProjectToolName } from "./ProjectLinks.logic";

interface Page {
  readonly id: string;
  readonly url: string;
}

/** Pages stay loaded behind the one on show; past this many, the one opened longest ago goes. */
const MAX_LOADED_PAGES = 6;

/**
 * The project's own sites, as a page over the thread. The thread can show beside it, on the right,
 * to ask for help. Its pages share the browser's sign-ins, and no agent drives them.
 */
export function SitesPage({
  threadRef,
  project,
  narrow,
  rightPanelOpen,
}: {
  readonly threadRef: ScopedThreadRef;
  readonly project: ToolsProject;
  /** No room for the thread beside the site. */
  readonly narrow: boolean;
  readonly rightPanelOpen: boolean;
}) {
  const gt = useGT();
  const router = useRouter();
  const { tool: shown, chat, show, setChat } = useSitesPageStore();
  const { key, saved, tools } = useProjectTools(threadRef.environmentId, project);
  const updateSettings = useAtomCommand(serverEnvironment.updateSettings, {
    label: "save project links",
  });
  const [editing, setEditing] = useState<ProjectTool | null>(null);
  const openInSystemBrowser = useOpenInSystemBrowser(threadRef.environmentId);
  const attachAnnotation = useAttachAnnotation(threadRef);
  const open = shown !== null;
  const beside = chat && !narrow;
  const { width, handlers, observeRow } = usePreviewPanelInlineSize({
    widthStorageKey: "relay:site-chat-width",
    defaultWidth: 440,
  });
  const site = tools.find(({ name }) => name === shown) ?? null;
  const current: Page | null = site && { id: `site:${site.name}:${key}`, url: site.url };
  const [pages, setPages] = useState<ReadonlyArray<Page>>([]);
  if (current && !pages.some((page) => page.id === current.id && page.url === current.url))
    setPages([...pages.filter(({ id }) => id !== current.id), current].slice(-MAX_LOADED_PAGES));
  // These outlive `shown` through the closing animation: the page on show, its name and its place.
  const [lastId, setLastId] = useState<string | null>(null);
  if (current && current.id !== lastId) setLastId(current.id);
  const [title, setTitle] = useState<{ name: ProjectToolName; Icon: Icon } | null>(null);
  if (shown !== null && shown !== title?.name) setTitle({ name: shown, Icon: TOOL_ICON[shown] });
  const [placedBeside, setPlacedBeside] = useState(false);
  if (open && placedBeside !== beside) setPlacedBeside(beside);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- gives way when a shortcut, an agent or a link opens the right panel beside the thread, whichever did it
  useEffect(() => {
    if (rightPanelOpen && beside) show(null);
  }, [rightPanelOpen, beside, show]);

  // The right panel gives way first: opening it is what closes a site beside the thread.
  const showChat = () => {
    useRightPanelStore.getState().close(rightPanelHostRef(threadRef));
    setChat(true);
  };

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- hands the site to the system browser where the app cannot show it, as on a machine without previews
  useEffect(() => {
    if (!site || canOpenLinksInApp(threadRef)) return;
    show(null);
    void openInSystemBrowser(site.url).catch(() => undefined);
  }, [site, threadRef, show, openInSystemBrowser]);

  // Opening a thread means reading it, also when it is the one already under the site.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- subscribes to the router while a site covers the thread
  useEffect(() => {
    if (!open || beside) return;
    return router.subscribe("onBeforeLoad", ({ fromLocation, toLocation }) => {
      if (!isAppModalPage(toLocation.pathname) && !isAppModalPage(fromLocation?.pathname ?? ""))
        show(null);
    });
  }, [router, open, beside, show]);

  const onAttach = useStableCallback(
    async (event: Parameters<Parameters<NonNullable<typeof previewBridge>["onAttach"]>[0]>[0]) => {
      const page = pages.find(
        ({ id }) => webviewOf(id)?.getWebContentsId() === event.webContentsId,
      );
      if (!page) return;
      const picked =
        event.annotation ?? (await previewBridge?.pickElement(page.id))?.annotation ?? null;
      if (!picked) return;
      await attachAnnotation(picked);
      showChat();
    },
  );
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- listens for the desktop's right-click menu, which adds a page to the chat
  useEffect(() => previewBridge?.onAttach((event) => void onAttach(event)), [onAttach]);

  if (pages.length === 0) return null;
  const run = (action: (id: string) => Promise<void> | undefined) => () => {
    if (lastId !== null) void action(lastId)?.catch(() => undefined);
  };
  const currentUrl = () =>
    lastId === null ? undefined : (webviewOf(lastId)?.getURL() ?? site?.url);
  return (
    <>
      <div
        ref={(host: HTMLDivElement) => {
          // The row holds the thread's width, for both sides and for a drag of the divider.
          host.parentElement?.style.setProperty(RESIZABLE_WIDTH_PROPERTY, `${width}px`);
          return observeRow(host);
        }}
        role="region"
        aria-label={gt`Project sites`}
        inert={!open}
        data-sites-page={open ? "open" : "closed"}
        data-beside={placedBeside || undefined}
        className="@container/sites absolute inset-0 z-51 flex min-w-0 flex-col overflow-clip bg-background"
        // Escape in the page's own bar; a site keeps the key for itself.
        onKeyDown={(event) => {
          if (event.key !== "Escape" || event.defaultPrevented) return;
          event.stopPropagation();
          show(null);
        }}
      >
        <div
          className={cn(
            "drag-region flex h-(--workspace-topbar-height) shrink-0 items-center gap-3 ps-3 pe-1.5",
            COLLAPSED_SIDEBAR_TITLEBAR_INSET_CLASS,
          )}
        >
          {title ? (
            <h2 className="flex min-w-0 items-center gap-2 text-sm font-medium">
              <title.Icon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
              <span className="truncate">{title.name}</span>
            </h2>
          ) : null}
          <div className="ms-auto flex items-center gap-1">
            <PageButton label={gt`Back`} onClick={run((id) => previewBridge?.goBack(id))}>
              <ArrowLeftIcon aria-hidden />
            </PageButton>
            <PageButton label={gt`Reload`} onClick={run((id) => previewBridge?.refresh(id))}>
              <RotateCwIcon aria-hidden />
            </PageButton>
            <Menu>
              <MenuTrigger
                render={<Button size="icon-sm" variant="ghost-muted" aria-label={gt`More`} />}
              >
                <EllipsisIcon aria-hidden />
              </MenuTrigger>
              <MenuPopup align="end">
                <MenuItem
                  onClick={() => {
                    const url = currentUrl();
                    if (url) void openInSystemBrowser(url);
                  }}
                >
                  <GlobeIcon aria-hidden />
                  {gt`Open in your browser`}
                </MenuItem>
                <MenuItem
                  onClick={() => site && setEditing({ ...site, url: currentUrl() ?? site.url })}
                >
                  <PencilIcon aria-hidden />
                  {gt`Change address`}
                </MenuItem>
              </MenuPopup>
            </Menu>
            {narrow ? null : (
              <PageButton
                label={beside ? gt`Hide the chat` : gt`Show the chat beside this page`}
                pressed={beside}
                onClick={() => (chat ? setChat(false) : showChat())}
              >
                <MessageSquareIcon aria-hidden />
              </PageButton>
            )}
            <PageButton label={gt`Close`} onClick={() => show(null)}>
              <XIcon aria-hidden />
            </PageButton>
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
      {editing ? (
        <ToolAddressDialog
          key={editing.name}
          tool={editing}
          inProject={!project.isScratch}
          onClose={() => setEditing(null)}
          onSave={(url) => {
            const rest = tools
              .filter(({ name }) => name !== editing.name)
              .flatMap(({ url }) => saved?.filter((link) => link.url === url) ?? []);
            void updateSettings({
              environmentId: threadRef.environmentId,
              input: { patch: { projectLinks: { [key]: [...rest, { url }] } } },
            });
          }}
        />
      ) : null}
      {open && beside ? (
        <RightPanelResizeHandle
          handlers={handlers}
          label={gt`Resize the chat`}
          className="right-(--resizable-width) left-auto z-52 w-(--frame-gap) [--resizable-width:inherit]"
        />
      ) : null}
    </>
  );
}

function PageButton({
  label,
  pressed,
  onClick,
  children,
}: {
  readonly label: string;
  readonly pressed?: boolean;
  readonly onClick: () => void;
  readonly children: React.ReactNode;
}) {
  return (
    <SharedTooltipTrigger
      label={label}
      side="bottom"
      render={
        <Button
          size="icon-sm"
          variant={pressed ? "secondary" : "ghost-muted"}
          aria-label={label}
          aria-pressed={pressed}
          onClick={onClick}
        />
      }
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
