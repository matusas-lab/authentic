import { useSelector } from "@legendapp/state/react";
import React from "react";
import { ScrollView, Share } from "react-native";
import { Button, Text, YStack } from "tamagui";
import {
  type BootstrapFailure,
  getBootstrapPhaseLabel,
} from "../bootstrap/app_bootstrap";
import {
  diagnosticRevision$,
  formatDeviceDiagnosticReport,
  recordDiagnostic,
} from "../utils/device_diagnostics";
import { copyDiagnosticText, runUiAction } from "../utils/ui_action_outcome";

interface DiagnosticRecoveryViewProps {
  readonly title: string;
  readonly summary: string;
  readonly referenceLine: string;
  readonly shareTitle: string;
  readonly retryLabel: string;
  readonly getDetailsText: () => string;
  readonly onRetry?: () => void;
  readonly testID?: string;
  readonly retryTestID?: string;
  readonly shareTestID?: string;
  readonly copyTestID?: string;
  readonly detailsTestID?: string;
}

function DiagnosticRecoveryView({
  title,
  summary,
  referenceLine,
  shareTitle,
  retryLabel,
  getDetailsText,
  onRetry,
  testID,
  retryTestID,
  shareTestID,
  copyTestID,
  detailsTestID,
}: DiagnosticRecoveryViewProps) {
  const [actionFeedback, setActionFeedback] = React.useState<{
    readonly message: string;
    readonly isError: boolean;
  } | null>(null);

  const detailsText = getDetailsText();

  const handleShareDiagnostics = async () => {
    setActionFeedback(null);
    const outcome = await runUiAction({
      fn: () =>
        Share.share({
          title: shareTitle,
          message: getDetailsText(),
        }),
      code: "DIAGNOSTIC_SHARE_FAILED",
      fallbackMessage:
        "Could not open share sheet. You can copy or select the details below.",
    });
    if (!outcome.ok && outcome.errorMessage) {
      setActionFeedback({ message: outcome.errorMessage, isError: true });
    }
  };

  const handleCopyDiagnostics = async () => {
    setActionFeedback(null);
    const outcome = await copyDiagnosticText(getDetailsText());
    if (outcome.ok) {
      setActionFeedback({
        message: "Diagnostic details copied",
        isError: false,
      });
    } else if (outcome.errorMessage) {
      setActionFeedback({ message: outcome.errorMessage, isError: true });
    }
  };

  return (
    <YStack
      flex={1}
      justify="center"
      items="center"
      p={24}
      gap={14}
      bg="background"
      testID={testID}
    >
      <Text fontSize={20} fontWeight="700" color="color">
        {title}
      </Text>
      <Text fontSize={14} color="color" text="center">
        {summary}
      </Text>
      <Text fontSize={12} color="placeholder-color" text="center">
        Authentic will not reset or delete your local data automatically. You
        can retry safely or copy/share the details below for support.
      </Text>
      <Text fontSize={12} color="placeholder-color" text="center">
        {referenceLine}
      </Text>
      <YStack gap={10} w="100%" maxW={280}>
        {onRetry ? (
          <Button bg="accent-background" onPress={onRetry} testID={retryTestID}>
            <Text color="accent-color" fontWeight="700">
              {retryLabel}
            </Text>
          </Button>
        ) : null}
        <Button
          bg="background-hover"
          borderColor="border-color"
          borderWidth={1}
          onPress={() => void handleShareDiagnostics()}
          testID={shareTestID}
        >
          <Text color="color" fontWeight="600">
            Share Diagnostics
          </Text>
        </Button>
        <Button
          bg="background-hover"
          borderColor="border-color"
          borderWidth={1}
          onPress={() => void handleCopyDiagnostics()}
          testID={copyTestID}
        >
          <Text color="color" fontWeight="600">
            Copy Diagnostics
          </Text>
        </Button>
      </YStack>
      {actionFeedback ? (
        <Text
          fontSize={12}
          color={actionFeedback.isError ? "red" : "green-500"}
          text="center"
        >
          {actionFeedback.message}
        </Text>
      ) : null}
      <YStack
        w="100%"
        maxW={360}
        maxH={180}
        bg="background-hover"
        borderColor="border-color"
        borderWidth={1}
        rounded={12}
        p={12}
      >
        <ScrollView>
          <Text fontSize={11} color="placeholder-color" testID={detailsTestID}>
            {detailsText}
          </Text>
        </ScrollView>
      </YStack>
    </YStack>
  );
}

export interface BootstrapFailureRecoveryProps {
  readonly failure: BootstrapFailure;
  readonly onRetry: () => void;
}

export function BootstrapFailureRecovery({
  failure,
  onRetry,
}: BootstrapFailureRecoveryProps) {
  const detailsText =
    failure.diagnosticDetails ??
    `${failure.safeSummary} (${failure.reference})`;

  return (
    <DiagnosticRecoveryView
      title="Unable to start Authentic"
      summary={failure.safeSummary}
      referenceLine={`Reference: ${failure.reference} (${getBootstrapPhaseLabel(failure.phase)})`}
      shareTitle="Authentic Startup Diagnostic"
      retryLabel="Retry Startup"
      getDetailsText={() => detailsText}
      onRetry={onRetry}
      testID="bootstrap-failure-recovery"
      retryTestID="bootstrap-retry-button"
      shareTestID="bootstrap-share-diagnostics-button"
      copyTestID="bootstrap-copy-diagnostics-button"
      detailsTestID="bootstrap-diagnostic-details"
    />
  );
}

export interface AppErrorFallbackProps {
  readonly error: unknown;
  readonly onRetry?: () => void;
}

export function AppErrorFallback({ error, onRetry }: AppErrorFallbackProps) {
  const [reference] = React.useState(() =>
    Date.now().toString(36).toUpperCase(),
  );
  // Subscribe to diagnosticRevision$ so componentDidCatch's entry updates the report after fallback mount
  useSelector(() => diagnosticRevision$.get());
  const safeMessage =
    error instanceof Error && error.message.trim().length > 0
      ? error.message.trim().slice(0, 180)
      : "An unexpected screen error occurred.";

  const buildReport = () =>
    formatDeviceDiagnosticReport({
      extraLines: [`UI Crash Reference: ${reference}`, `Error: ${safeMessage}`],
    });

  return (
    <DiagnosticRecoveryView
      title="Something went wrong"
      summary={safeMessage}
      referenceLine={`Reference: ${reference}`}
      shareTitle="Authentic Crash Report"
      retryLabel="Try Again"
      getDetailsText={buildReport}
      onRetry={onRetry}
      testID="app-error-boundary-fallback"
      retryTestID="error-boundary-retry-button"
      shareTestID="error-boundary-share-button"
      copyTestID="error-boundary-copy-button"
      detailsTestID="error-boundary-diagnostic-details"
    />
  );
}

interface AppErrorBoundaryProps {
  readonly children: React.ReactNode;
}

interface AppErrorBoundaryState {
  readonly error: unknown;
}

export class AppErrorBoundary extends React.Component<
  AppErrorBoundaryProps,
  AppErrorBoundaryState
> {
  state: AppErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: unknown): AppErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: unknown, info: React.ErrorInfo): void {
    recordDiagnostic({
      category: "ui_render",
      severity: "error",
      code: "REACT_ERROR_BOUNDARY",
      error,
      context: {
        componentStack: info?.componentStack?.slice(0, 150) ?? null,
      },
    });
  }

  private handleReset = () => {
    this.setState({ error: null });
  };

  render(): React.ReactNode {
    if (this.state.error !== null) {
      return (
        <AppErrorFallback error={this.state.error} onRetry={this.handleReset} />
      );
    }
    return this.props.children;
  }
}
