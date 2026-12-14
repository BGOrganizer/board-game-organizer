import { clearSessionQueryCache } from "@board-game-organizer/shared";
import { Skeleton } from "@heroui/react";
import { setupI18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import { useLingui } from "@lingui/react/macro";
import { App, type McpUiHostContext } from "@modelcontextprotocol/ext-apps";
import { QueryClient, QueryClientProvider, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { InviteCardView } from "@/components/invites/InviteCardView";
import { messages as en } from "../../../../messages/en.js";
import { messages as it } from "../../../../messages/it.js";
import manifest from "../../package.json" with { type: "json" };
import { CatalogResults, supportsCatalogResult } from "./CatalogResults";
import { GroupCreated, groupResult } from "./GroupCreated";
import { GroupCreation } from "./GroupCreation";
import { LocationResults } from "./LocationResults";
import { McpGameListRow } from "./McpGameListRow";
import { OperationResult } from "./OperationResult";
import { PeopleResults, supportsPeopleResult } from "./PeopleResults";
import { record, type ToolOutput, toolOutput } from "./protocol";
import { RankingResults } from "./RankingResults";
import { RecordDetailResults } from "./RecordDetailResults";
import { isRecordResultOperation, RecordResults, readRecordDetail } from "./RecordResults";
import { RecordSelection } from "./RecordSelection";
import { TableFinalResults } from "./TableFinalResults";
import { WidgetNavigation } from "./WidgetNavigation";
import { useResetWidgetToasts, WidgetToastProvider } from "./WidgetToasts";

const i18n = setupI18n({ locale: "en", messages: { en, it } });

type Response = { output: ToolOutput | undefined; input: unknown; sequence: number };

export function Widget() {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          // Hidden views release their observers, so retain their paged data for Back.
          queries: {
            gcTime: Infinity,
            retry: false,
            refetchOnWindowFocus: false,
            refetchOnReconnect: false,
          },
        },
      }),
  );
  return (
    <I18nProvider i18n={i18n}>
      <QueryClientProvider client={queryClient}>
        <WidgetToastProvider>
          <WidgetResponse />
        </WidgetToastProvider>
      </QueryClientProvider>
    </I18nProvider>
  );
}

function WidgetResponse() {
  const { t } = useLingui();
  const queryClient = useQueryClient();
  const [app] = useState(
    () =>
      new App(
        { name: "Board Game Organizer", version: manifest.version },
        { availableDisplayModes: ["inline", "fullscreen"] },
      ),
  );
  const [response, setResponse] = useState<Response>();
  const [failed, setFailed] = useState(false);
  const [displayMode, setDisplayMode] = useState<McpUiHostContext["displayMode"]>();
  const [displayModes, setDisplayModes] = useState<McpUiHostContext["availableDisplayModes"]>();
  const viewer = useRef<string>(undefined);
  const resetToasts = useResetWidgetToasts();
  const updateViewer = useCallback(
    (viewerUserId: string) => {
      if (viewer.current && viewer.current !== viewerUserId) resetToasts();
      viewer.current = viewerUserId;
    },
    [resetToasts],
  );

  useEffect(() => {
    let live = true;
    let input: unknown;
    let sequence = 0;

    function updateHost(context: McpUiHostContext | undefined) {
      if (context?.locale) {
        const locale = context.locale.toLowerCase().startsWith("it") ? "it" : "en";
        i18n.activate(locale);
        document.documentElement.lang = locale;
      }
      if (context?.theme) {
        document.documentElement.dataset.theme = context.theme;
        document.documentElement.classList.toggle("dark", context.theme === "dark");
        document.documentElement.classList.toggle("light", context.theme === "light");
      }
      if (context?.displayMode) setDisplayMode(context.displayMode);
      if (context?.availableDisplayModes) setDisplayModes(context.availableDisplayModes);
      if (context?.safeAreaInsets) {
        for (const side of ["top", "right", "bottom", "left"] as const) {
          const inset = context.safeAreaInsets[side];
          document.documentElement.style.setProperty(`--mcp-inset-${side}`, `${inset}px`);
        }
      }
    }

    app.ontoolinput = (message) => {
      input = message.arguments;
    };
    app.ontoolresult = (result) => {
      if (!live) return;
      const output = toolOutput(result);
      if (output?.viewerUserId) {
        if (viewer.current && viewer.current !== output.viewerUserId)
          clearSessionQueryCache(queryClient);
        updateViewer(output.viewerUserId);
      }
      setFailed(false);
      setResponse({ output, input, sequence: sequence++ });
    };
    app.onhostcontextchanged = (context) => updateHost(context);
    app.ontoolcancelled = () => {
      if (live) setFailed(true);
    };
    app.onteardown = async () => {
      live = false;
      resetToasts();
      return {};
    };
    void app.connect().then(
      () => {
        if (live) updateHost(app.getHostContext());
      },
      () => {
        if (live) setFailed(true);
      },
    );
    return () => {
      live = false;
      void app.close();
    };
  }, [app, queryClient, resetToasts, updateViewer]);

  if (failed || (response && !response.output)) {
    return <p role="alert" className="text-danger">{t`Something went wrong`}</p>;
  }
  if (!response?.output) {
    return <Skeleton aria-label={t`Loading…`} className="h-20 w-full rounded-xl" />;
  }

  const { output, input, sequence } = response;
  return (
    <WidgetNavigation
      key={sequence}
      app={app}
      output={output}
      input={input}
      displayMode={displayMode}
      displayModes={displayModes}
      onDisplayModeChange={setDisplayMode}
      render={(next, nextInput, detailTab) => (
        <WidgetFrame app={app} output={next} input={nextInput} detailTab={detailTab} />
      )}
      onViewerChange={updateViewer}
    />
  );
}

function WidgetFrame({
  app,
  output,
  input,
  detailTab,
}: {
  app: App;
  output: ToolOutput;
  input: unknown;
  detailTab?: string;
}) {
  if (output.operation === "show_bgo_records") {
    return (
      <RecordSelection app={app} view={output.widgetView} viewerUserId={output.viewerUserId} />
    );
  }
  if (["get_event", "get_group", "get_table"].includes(output.operation)) {
    const recordDetail = readRecordDetail(output.operation, output.data);
    if (recordDetail)
      return (
        <RecordDetailResults
          app={app}
          row={recordDetail}
          initialTab={detailTab}
          viewerUserId={output.viewerUserId}
        />
      );
  }
  if (isRecordResultOperation(output.operation)) {
    const table = output.operation === "save_table_result" ? record(output.data)?.table : undefined;
    return (
      <section className="space-y-3">
        <RecordResults
          app={app}
          operation={output.operation}
          data={output.data}
          input={input}
          viewerUserId={output.viewerUserId}
          renderGameRow={(game) => <McpGameListRow key={game.id} app={app} game={game} />}
        />
        {table ? <TableFinalResults app={app} data={table} /> : null}
      </section>
    );
  }
  if (
    output.operation === "list_global_leaderboard" ||
    output.operation === "list_group_leaderboard" ||
    output.operation === "list_table_leaderboard"
  ) {
    return (
      <RankingResults app={app} operation={output.operation} data={output.data} input={input} />
    );
  }
  if (output.operation === "prepare_group_creation") {
    return <GroupCreation app={app} data={output.data} viewerUserId={output.viewerUserId} />;
  }
  if (output.operation === "create_group") {
    const saved = groupResult.safeParse(output.data).data;
    if (saved) return <GroupCreated app={app} group={saved} />;
  }
  if (supportsPeopleResult(output.operation)) {
    return (
      <PeopleResults
        app={app}
        operation={output.operation}
        data={output.data}
        input={input}
        viewerUserId={output.viewerUserId}
      />
    );
  }
  if (supportsCatalogResult(output.operation)) {
    return (
      <CatalogResults app={app} operation={output.operation} data={output.data} input={input} />
    );
  }
  if (
    ["search_locations", "list_favorite_locations", "save_favorite_location"].includes(
      output.operation,
    ) &&
    !Array.isArray(record(output.data)?.keys)
  ) {
    return (
      <LocationResults app={app} operation={output.operation} data={output.data} input={input} />
    );
  }
  if (output.operation === "create_invite") {
    const link = record(output.data)?.link;
    if (typeof link === "string") return <InviteCardView link={link} />;
  }
  return <OperationResult data={output.data} operation={output.operation} />;
}
