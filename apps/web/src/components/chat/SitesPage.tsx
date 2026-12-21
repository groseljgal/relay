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
import { COLLAPSED_SIDEBAR_TITLEBAR_INSET_CLASS } from "../../workspaceTitlebar";
import { previewBridge } from "../preview/previewBridge";
import { RightPanelResizeHandle } from "../preview/RightPanelResizeHandle";
import { useAttachAnnotation } from "../preview/useAttachAnnotation";
import { stackedThreadToast, toastManager } from "../ui/toast";
import { Button } from "../ui/button";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "../ui/menu";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { isAppModalPage } from "../sidebar/mainAppLocation";
import {
  ServiceDialog,
  ServiceIcon,
  type ServicesProject,
  useProjectServices,
} from "./ProjectLinks";
import { learnServicePage, type ProjectService, serviceEntryUrl } from "./ProjectLinks.logic";

interface Page {
  readonly id: string;
  readonly url: string;
}

/** Pages stay loaded behind the one on show; past this many, the one opened longest ago goes. */
const MAX_LOADED_PAGES = 6;

/**
 * The project's connected services, as a page over the thread. The thread can show beside it, on the right,
 * to ask for help. Its pages share the browser's sign-ins, and no agent drives them.
 */
export function SitesPage({
  threadRef,
  project,
  narrow,
  rightPanelOpen,
}: {
  readonly threadRef: ScopedThreadRef;
  readonly project: ServicesProject & { readonly title: string };
  /** No room for the thread beside the site. */
  readonly narrow: boolean;
  readonly rightPanelOpen: boolean;
}) {
  const gt = useGT();
  const router = useRouter();
  const { service: shown, chat, show, setChat } = useSitesPageStore();
  const { key, services, save } = useProjectServices(threadRef.environmentId, project);
  const [editing, setEditing] = useState<{ service: ProjectService; visited: string } | null>(null);
  const openInSystemBrowser = useOpenInSystemBrowser(threadRef.environmentId);
  const attachAnnotation = useAttachAnnotation(threadRef);
  const open = shown !== null;
  const beside = chat && !narrow;
  const { width, handlers, observeRow } = usePreviewPanelInlineSize({
    widthStorageKey: "relay:site-chat-width",
    defaultWidth: 440,
  });
  const site = services.find(({ id }) => id === shown) ?? null;
  const current: Page | null = site && { id: `site:${site.id}:${key}`, url: site.url };
  const [pages, setPages] = useState<ReadonlyArray<Page>>([]);
  const loaded = current && pages.find((page) => page.id === current.id);
  // A page that was just learned is the one on show; loading its address again would lose the place.
  const [learned, setLearned] = useState<{ id: string; url: string } | null>(null);
  if (
    current &&
    loaded?.url !== current.url &&
    !(loaded && learned?.id === current.id && learned.url === current.url)
  )
    setPages([...pages.filter(({ id }) => id !== current.id), current].slice(-MAX_LOADED_PAGES));
  // These outlive `shown` through the closing animation: the page on show, its name and its place.
  const [lastId, setLastId] = useState<string | null>(null);
  if (current && current.id !== lastId) setLastId(current.id);
  const [title, setTitle] = useState<ProjectService | null>(null);
  if (site && (site.id !== title?.id || site.name !== title.name || site.url !== title.url))
    setTitle(site);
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

  // The next project may not have a service the last one had added.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- closes the page when another project, or a removal, takes away what it shows
  useEffect(() => {
    if (shown !== null && site === null) show(null);
  }, [shown, site, show]);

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
      if (
        !useSitesPageStore.getState().changingProject &&
        !isAppModalPage(toLocation.pathname) &&
        !isAppModalPage(fromLocation?.pathname ?? "")
      )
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

  const onVisit = (page: Page, visited: string) => {
    if (!site?.known || site.connected || page.id !== current?.id || project.isScratch) return;
    const url = learnServicePage(site.known, visited);
    if (url === null) return;
    setLearned({ id: page.id, url });
    save(site, { name: site.name, url });
    toastManager.add(
      stackedThreadToast({
        type: "success",
        title: gt`${{ service: site.name }} opens here for ${{ project: project.title }}`,
        description: gt`Change the address with the pencil beside its name.`,
      }),
    );
  };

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
            "drag-region flex h-(--workspace-topbar-height) shrink-0 items-center gap-3 border-b border-border ps-3 pe-1.5",
            COLLAPSED_SIDEBAR_TITLEBAR_INSET_CLASS,
          )}
        >
          {title ? (
            <h2 className="flex min-w-0 items-center gap-2 text-sm font-medium">
              <ServiceIcon service={title} className="text-muted-foreground" />
              <span className="truncate">{title.name}</span>
              {project.isScratch ? null : (
                <span className="truncate font-normal text-muted-foreground">{project.title}</span>
              )}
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
                  onClick={() =>
                    site && setEditing({ service: site, visited: currentUrl() ?? site.url })
                  }
                >
                  <PencilIcon aria-hidden />
                  {gt`Edit name and address`}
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
          </div>
        </div>
        <div className="relative min-h-0 flex-1 overflow-clip">
          {pages.map((page) => (
            <SitePage
              key={`${page.id}:${page.url}`}
              page={page}
              environmentId={threadRef.environmentId}
              shown={page.id === lastId}
              onScreen={open && page.id === lastId}
              onVisit={onVisit}
            />
          ))}
        </div>
      </div>
      {editing ? (
        <ServiceDialog
          key={editing.service.id}
          service={{ ...editing.service, url: editing.visited }}
          projectName={project.isScratch ? null : project.title}
          onClose={() => setEditing(null)}
          onSave={(next) => save(editing.service, next)}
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
  onScreen,
  onVisit,
}: {
  readonly page: Page;
  readonly environmentId: ScopedThreadRef["environmentId"];
  readonly shown: boolean;
  /** Shown and the Sites page open; the desktop routes input to a page by this. */
  readonly onScreen: boolean;
  readonly onVisit: (page: Page, url: string) => void;
}) {
  const gt = useGT();
  const config = usePreviewWebviewConfig(environmentId);
  const ref = useRef<HTMLElement | null>(null);
  const { id } = page;
  const visited = useStableCallback((event: Event) =>
    onVisit(page, (event as Event & { readonly url: string }).url),
  );
  const onScreenNow = useStableCallback(() => onScreen);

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
        withDesktopTab(id, () => bridge.setShown(id, onScreenNow()));
      });
    webview.addEventListener("did-attach", register);
    webview.addEventListener("did-navigate", visited);
    webview.addEventListener("did-navigate-in-page", visited);
    // A link that asks for a new tab continues here: these pages have no tabs.
    const stopLinks = bridge.onOpenLink(({ tabId, url }) => {
      if (tabId === id) void bridge.navigate(id, url).catch(() => undefined);
    });
    return () => {
      disposed = true;
      stopLinks();
      webview.removeEventListener("did-attach", register);
      webview.removeEventListener("did-navigate", visited);
      webview.removeEventListener("did-navigate-in-page", visited);
      lease.release();
    };
  }, [config, id, onScreenNow, visited]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- tells the desktop whether this page is on screen, which decides where input meant for it goes
  useEffect(() => {
    const bridge = previewBridge;
    if (!config || !bridge) return;
    withDesktopTab(id, () => bridge.setShown(id, onScreen));
    return () => withDesktopTab(id, () => bridge.setShown(id, false));
  }, [config, id, onScreen]);

  if (!config) return null;
  return (
    <webview
      ref={ref as never}
      // Electron needs allowpopups at attachment. React drops boolean values for unknown attributes.
      {...({ allowpopups: "true" } as unknown as { readonly allowpopups?: boolean })}
      src={serviceEntryUrl(page.url)}
      partition={config.partition}
      webpreferences={config.webPreferences}
      {...(config.preloadUrl ? { preload: config.preloadUrl } : {})}
      data-site-page={id}
      aria-label={gt`Project site`}
      aria-hidden={shown ? undefined : true}
      className={cn(
        // Hidden rather than transparent: a transparent page keeps drawing behind the one on show.
        "absolute inset-0 flex bg-background transition-[opacity,visibility] duration-quick",
        !shown && "pointer-events-none invisible opacity-0",
      )}
    />
  );
}
