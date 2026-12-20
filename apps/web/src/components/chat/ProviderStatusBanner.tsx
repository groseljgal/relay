import {
  AuthProvidersManageScope,
  type EnvironmentId,
  isManagedDriverAllowed,
  type ProviderInstanceId,
  type ServerProvider,
} from "@t3tools/contracts";
import { useAtomValue } from "@effect/atom-react";
import { useNavigate } from "@tanstack/react-router";
import { mSource, msg, useGT, useMessages } from "gt-react";
import { useRef, useState, useSyncExternalStore } from "react";
import { useNotice } from "../../hooks/useNotice";
import type { MessageResolver } from "../../i18n/messages";
import { welcomeGuidesInstance } from "../../onboarding/welcomePage.logic";
import { formatProviderDriverKindLabel } from "../../providerModels";
import { appAtomRegistry } from "../../rpc/atomRegistry";
import { useEnvironments } from "../../state/environments";
import { serverEnvironment } from "../../state/server";
import { useEnvironmentScope } from "../../state/session";
import { useAtomCommand } from "../../state/use-atom-command";

function getIncompatibleVersion(status: ServerProvider) {
  const compatibility = status.compatibilityAdvisory;
  if (status.status === "error" && status.auth.status === "unauthenticated") return null;
  return compatibility?.status === "broken" ||
    (status.status === "ready" && compatibility?.status === "unsupported")
    ? compatibility
    : null;
}

export function getProviderStatusBannerKey(status: ServerProvider | null): string | null {
  if (!status || status.status === "disabled") return null;
  const incompatible = getIncompatibleVersion(status);
  if (incompatible) {
    return [
      status.instanceId,
      incompatible.status,
      status.version ?? "",
      incompatible.message ?? "",
    ].join("\u0000");
  }
  if (status.status === "ready") return null;
  // Antigravity validates credentials at session start; unknown restart auth is not failure.
  if (
    status.driver === "antigravity" &&
    status.installed &&
    status.status === "warning" &&
    status.auth.status === "unknown"
  ) {
    return null;
  }
  return [status.instanceId, status.status, status.auth.status, status.message ?? ""].join(
    "\u0000",
  );
}

export function shouldShowProviderStatusBanner(
  status: ServerProvider | null,
  isDismissed: boolean,
): boolean {
  return getProviderStatusBannerKey(status) !== null && !isDismissed;
}

// Built-in instance ids such as `codex` repeat across environments.
export function getProviderStatusDismissalKey(
  environmentId: string | undefined,
  status: ServerProvider | null,
): string | null {
  const bannerKey = getProviderStatusBannerKey(status);
  return bannerKey === null ? null : `${environmentId ?? ""}\u0000${bannerKey}`;
}

// A dismissal lasts the session, not one view, so opening another thread cannot bring it back.
const sessionDismissedProviderStatusBannerKeys = new Set<string>();
const dismissalListeners = new Set<() => void>();

export function dismissProviderStatusBannerForSession(bannerKey: string | null): void {
  if (bannerKey === null || sessionDismissedProviderStatusBannerKeys.has(bannerKey)) return;
  sessionDismissedProviderStatusBannerKeys.add(bannerKey);
  for (const listener of dismissalListeners) listener();
}

export function isProviderStatusBannerDismissedForSession(bannerKey: string | null): boolean {
  return bannerKey !== null && sessionDismissedProviderStatusBannerKeys.has(bannerKey);
}

function subscribeToDismissals(listener: () => void) {
  dismissalListeners.add(listener);
  return () => dismissalListeners.delete(listener);
}

export function useProviderStatusBannerDismissed(bannerKey: string | null): boolean {
  return useSyncExternalStore(subscribeToDismissals, () =>
    isProviderStatusBannerDismissedForSession(bannerKey),
  );
}

export function hasProviderSetup(status: ServerProvider): boolean {
  return (
    status.driver === "antigravity" ||
    status.setup?.canAuthenticate === true ||
    status.setup?.canInstall === true
  );
}

/**
 * What the Welcome page can do for a provider the server can set up: install a CLI that was never
 * installed, or sign in a signed-out one. Null for every other state, which keeps its usual banner.
 */
export function welcomeSetupFor(status: ServerProvider): "install" | "signIn" | null {
  if (!status.installed) return status.setup?.canInstall === true ? "install" : null;
  return status.auth.status === "unauthenticated" && status.setup?.canAuthenticate === true
    ? "signIn"
    : null;
}

/** Components pass `useMessages()` so the message follows a language switch. */
export function getProviderStatusMessage(
  status: ServerProvider,
  resolve: MessageResolver = mSource,
): string {
  if (
    status.auth.status !== "unauthenticated" &&
    status.compatibilityAdvisory?.status === "broken" &&
    status.compatibilityAdvisory.message
  ) {
    return status.compatibilityAdvisory.message;
  }
  if (status.message) return status.message;
  const providerName = status.displayName?.trim() || formatProviderDriverKindLabel(status.driver);
  if (!status.installed && hasProviderSetup(status)) {
    return resolve(
      msg`Open provider setup to install ${{ provider: formatProviderDriverKindLabel(status.driver) }} on this environment.`,
    );
  }
  if (status.auth.status === "unauthenticated") {
    if (hasProviderSetup(status)) {
      return status.driver === "antigravity"
        ? resolve(msg("Open provider setup to sign in with Google."))
        : resolve(msg("Open provider setup to sign in."));
    }
    return resolve(msg("Sign in via the CLI to authenticate again."));
  }
  return status.status === "ready"
    ? resolve(msg("No models are available for this provider."))
    : status.status === "error"
      ? resolve(msg`${{ provider: providerName }} provider is unavailable.`)
      : resolve(msg`${{ provider: providerName }} provider has limited availability.`);
}

/** Says in the corner what keeps the thread's provider from working, with the way to fix it. */
export function useProviderStatusNotice({
  environmentId,
  dismissalKey,
  onOpenProviderSetup,
  status,
}: {
  environmentId: EnvironmentId;
  dismissalKey: string | null;
  onOpenProviderSetup: (instanceId: ProviderInstanceId) => void;
  status: ServerProvider | null;
}) {
  const gt = useGT();
  const messages = useMessages();
  const navigate = useNavigate();
  const { environments } = useEnvironments();
  const canRefresh = useAtomValue(serverEnvironment.refreshProviders.permissionAtom(environmentId));
  // Welcome refuses Set up without this, so the banner offers it only with it.
  const canManageProviders = useEnvironmentScope(environmentId, AuthProvidersManageScope);
  const refreshProviders = useAtomCommand(serverEnvironment.refreshProviders, {
    label: "Refresh provider status",
  });
  const refreshingRef = useRef(false);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const refresh = async () => {
    if (!status || !canRefresh || refreshingRef.current) return;
    refreshingRef.current = true;
    setIsRefreshing(true);
    await refreshProviders({
      environmentId,
      input: { instanceId: status.instanceId, refreshModels: true },
    });
    refreshingRef.current = false;
    setIsRefreshing(false);
  };
  // Welcome sets up only its first-class rows; another instance opens its own provider settings.
  const openSetup = (instanceId: ProviderInstanceId) => {
    const policy = appAtomRegistry.get(
      serverEnvironment.configValueAtom(environmentId),
    )?.managedPolicy;
    const allowed = (
      appAtomRegistry.get(serverEnvironment.providersValueAtom(environmentId)) ?? []
    ).filter((provider) => isManagedDriverAllowed(policy, provider.driver));
    if (welcomeGuidesInstance(allowed, instanceId)) {
      void navigate({
        to: "/welcome",
        search: { setup: instanceId },
        hash: `agents:${environmentId}`,
      });
    } else {
      void navigate({ to: "/settings/providers", search: { environmentId, instanceId } });
    }
  };

  const setup = status && canManageProviders ? welcomeSetupFor(status) : null;
  const shown = status !== null && getProviderStatusBannerKey(status) !== null;
  useNotice(
    shown ? `${dismissalKey}\u0000${setup}` : null,
    `${isRefreshing}\u0000${canRefresh}`,
    () => {
      const provider = status!;
      const providerName =
        provider.displayName?.trim() || formatProviderDriverKindLabel(provider.driver);
      const onDismiss = () => dismissProviderStatusBannerForSession(dismissalKey);
      if (setup !== null) {
        const computer =
          environments.find((environment) => environment.environmentId === environmentId)?.label ??
          gt`this computer`;
        return {
          type: "info",
          title:
            setup === "install"
              ? gt`${{ provider: providerName }} is not set up`
              : gt`${{ provider: providerName }} is not signed in`,
          description:
            setup === "install"
              ? gt`Install it on ${{ computer }} and sign in. It takes about a minute.`
              : gt`Sign in to use it on ${{ computer }}.`,
          actionProps: {
            children: gt`Set up ${{ provider: providerName }}`,
            onClick: () => openSetup(provider.instanceId),
          },
          onDismiss,
        };
      }
      const incompatible = getIncompatibleVersion(provider);
      const isWarning =
        incompatible?.status !== "broken" &&
        (provider.status === "warning" || incompatible !== null);
      const refreshProps = {
        children: isRefreshing ? gt`Refreshing...` : gt`Refresh`,
        disabled: !canRefresh || isRefreshing,
        onClick: () => void refresh(),
      };
      return {
        type: isWarning ? "warning" : "error",
        priority: isWarning ? "low" : "high",
        title:
          provider.status === "error" && provider.auth.status === "unauthenticated"
            ? gt`${{ provider: providerName }} is unauthenticated`
            : incompatible
              ? incompatible.status === "broken"
                ? gt`${{ provider: providerName }} ${{ version: provider.version ?? "" }} is known to be broken`
                : gt`${{ provider: providerName }} ${{ version: provider.version ?? "" }} is unsupported`
              : gt`${{ provider: providerName }} provider status`,
        description: incompatible?.message ?? getProviderStatusMessage(provider, messages),
        onDismiss,
        ...(hasProviderSetup(provider)
          ? {
              actionProps: {
                children: gt`Open provider setup`,
                onClick: () => onOpenProviderSetup(provider.instanceId),
              },
              data: { secondaryActionProps: refreshProps },
            }
          : { actionProps: refreshProps, actionVariant: "outline" as const }),
      };
    },
  );
}
