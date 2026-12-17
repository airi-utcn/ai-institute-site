import * as React from "react";
import {
  Badge,
  Box,
  Button,
  Field,
  Flex,
  SingleSelect,
  SingleSelectOption,
  Typography,
} from "@strapi/design-system";
import { ArrowClockwise } from "@strapi/icons";
import { Layouts, Page, useFetchClient } from "@strapi/strapi/admin";
import { useTheme } from "styled-components";

import {
  DEFAULT_RANGE_DAYS,
  RANGE_OPTIONS,
  barWidth,
  botCategoryLabel,
  botCategoryShortLabel,
  campaignLabel,
  chartScale,
  countryName,
  displayLabel,
  formatDay,
  formatNumber,
  formatPercent,
  languageName,
  type AnalyticsPageRow,
  type AnalyticsReport,
  type AnalyticsSeriesPoint,
  type BotCrawlerRow,
  type CampaignRow,
} from "./analytics-dashboard";

interface ReportResponse {
  data: AnalyticsReport;
}

type PageState =
  | { status: "loading" }
  | { status: "error"; statusCode?: number }
  | { status: "ready"; report: AnalyticsReport };

interface BarRow {
  key: string;
  label: string;
  pageviews: number;
  visitors?: number;
}

const BORDER = "1px solid rgba(0,0,0,0.06)";
const TABLE_COLUMN_WIDTH = 54;

function EmptyHint({ children }: { children: React.ReactNode }) {
  return (
    <Typography tag="p" variant="pi" textColor="neutral500">
      {children}
    </Typography>
  );
}

function Panel({
  title,
  subtitle,
  width = "1 1 22rem",
  children,
}: {
  title: string;
  subtitle?: string;
  width?: string;
  children: React.ReactNode;
}) {
  return (
    <Box
      background="neutral0"
      hasRadius
      shadow="tableShadow"
      padding={5}
      flex={width}
      minWidth="18rem"
    >
      <Box marginBottom={4}>
        <Typography tag="h2" variant="delta">
          {title}
        </Typography>
        {subtitle ? (
          <Typography tag="p" variant="pi" textColor="neutral600">
            {subtitle}
          </Typography>
        ) : null}
      </Box>
      {children}
    </Box>
  );
}

function SummaryCard({
  label,
  value,
  hint,
}: {
  label: string;
  value: string;
  hint: string;
}) {
  return (
    <Box
      background="neutral0"
      hasRadius
      shadow="tableShadow"
      padding={4}
      flex="1 1 10rem"
      minWidth="10rem"
    >
      <Typography tag="p" variant="pi" textColor="neutral600">
        {label}
      </Typography>
      <Typography tag="p" variant="alpha" textColor="neutral800" marginTop={2}>
        {value}
      </Typography>
      <Typography tag="p" variant="pi" textColor="neutral500" marginTop={2}>
        {hint}
      </Typography>
    </Box>
  );
}

function TopPagesTable({ rows }: { rows: AnalyticsPageRow[] }) {
  if (rows.length === 0) {
    return <EmptyHint>No people pageviews in this range.</EmptyHint>;
  }

  return (
    <Box overflow="auto">
      <Box style={{ minWidth: 280 }}>
        <Flex
          justifyContent="space-between"
          alignItems="center"
          gap={3}
          paddingBottom={2}
          style={{ borderBottom: BORDER }}
        >
          <Typography variant="sigma" textColor="neutral600">
            Page
          </Typography>
          <Flex gap={4} style={{ flexShrink: 0 }}>
            <Typography
              variant="sigma"
              textColor="neutral600"
              style={{ width: TABLE_COLUMN_WIDTH, textAlign: "right" }}
            >
              Views
            </Typography>
            <Typography
              variant="sigma"
              textColor="neutral600"
              style={{ width: TABLE_COLUMN_WIDTH, textAlign: "right" }}
            >
              Visitors
            </Typography>
            <Typography
              variant="sigma"
              textColor="neutral600"
              style={{ width: TABLE_COLUMN_WIDTH, textAlign: "right" }}
            >
              Sessions
            </Typography>
          </Flex>
        </Flex>
        {rows.map((row) => (
          <Flex
            key={row.path}
            justifyContent="space-between"
            alignItems="center"
            gap={3}
            paddingTop={2}
            paddingBottom={2}
            style={{ borderBottom: `1px solid rgba(0,0,0,0.03)` }}
          >
            <Typography
              variant="omega"
              textColor="neutral800"
              ellipsis
              title={row.path}
              style={{ minWidth: 0, flex: 1 }}
            >
              {row.path}
            </Typography>
            <Flex gap={4} style={{ flexShrink: 0 }}>
              <Typography
                variant="pi"
                textColor="neutral800"
                style={{ width: TABLE_COLUMN_WIDTH, textAlign: "right" }}
              >
                {formatNumber(row.pageviews)}
              </Typography>
              <Typography
                variant="pi"
                textColor="neutral600"
                style={{ width: TABLE_COLUMN_WIDTH, textAlign: "right" }}
              >
                {formatNumber(row.visitors)}
              </Typography>
              <Typography
                variant="pi"
                textColor="neutral600"
                style={{ width: TABLE_COLUMN_WIDTH, textAlign: "right" }}
              >
                {formatNumber(row.sessions)}
              </Typography>
            </Flex>
          </Flex>
        ))}
      </Box>
    </Box>
  );
}

function BreakdownBars({
  rows,
  empty,
}: {
  rows: BarRow[];
  empty: string;
}) {
  if (rows.length === 0) {
    return <EmptyHint>{empty}</EmptyHint>;
  }

  const max = Math.max(...rows.map((row) => row.pageviews), 1);

  return (
    <Box>
      {rows.map((row) => (
        <Box key={row.key} marginBottom={3}>
          <Flex justifyContent="space-between" alignItems="center" gap={2}>
            <Typography
              variant="pi"
              fontWeight="semiBold"
              textColor="neutral800"
              ellipsis
              title={row.label}
              style={{ minWidth: 0, flex: 1 }}
            >
              {row.label}
            </Typography>
            <Typography
              variant="pi"
              textColor="neutral600"
              style={{ whiteSpace: "nowrap", flexShrink: 0 }}
            >
              {formatNumber(row.pageviews)} views
              {typeof row.visitors === "number"
                ? ` · ${formatNumber(row.visitors)} visitors`
                : ""}
            </Typography>
          </Flex>
          <Box
            background="neutral150"
            hasRadius
            height="0.4rem"
            marginTop={1}
            overflow="hidden"
          >
            <Box
              background="primary600"
              hasRadius
              height="0.4rem"
              style={{ width: barWidth(row.pageviews, max) }}
            />
          </Box>
        </Box>
      ))}
    </Box>
  );
}

function shortDay(day: string): string {
  return formatDay(day).replace(/,\s*\d{4}$/, "");
}

function DailyChart({ series }: { series: AnalyticsSeriesPoint[] }) {
  const theme = useTheme() as { colors?: Record<string, string> };
  const colors = theme?.colors || {};
  const humanColor = colors.primary600 || "#4945FF";
  const botColor = colors.warning600 || "#D9822B";
  const gridColor = colors.neutral300 || "#DCDCE4";
  const textColor = colors.neutral600 || "#666687";

  if (
    series.length === 0 ||
    series.every((point) => point.humanPageviews === 0 && point.botPageviews === 0)
  ) {
    return <EmptyHint>No pageviews were recorded in this range.</EmptyHint>;
  }

  const width = 800;
  const height = 220;
  const left = 48;
  const right = 16;
  const top = 16;
  const bottom = 30;
  const innerWidth = width - left - right;
  const innerHeight = height - top - bottom;
  const maxValue = Math.max(
    ...series.map((point) => Math.max(point.humanPageviews, point.botPageviews)),
  );
  const scale = chartScale(maxValue);

  const xFor = (index: number) =>
    series.length === 1
      ? left + innerWidth / 2
      : left + (index / (series.length - 1)) * innerWidth;
  const yFor = (value: number) =>
    top + innerHeight - (Math.max(0, value) / scale.max) * innerHeight;

  const linePath = (key: "humanPageviews" | "botPageviews") =>
    series
      .map(
        (point, index) =>
          `${index === 0 ? "M" : "L"}${xFor(index).toFixed(2)},${yFor(point[key]).toFixed(2)}`,
      )
      .join(" ");

  const areaPath = (key: "humanPageviews" | "botPageviews") =>
    `${linePath(key)} L${xFor(series.length - 1).toFixed(2)},${yFor(0).toFixed(2)} L${xFor(0).toFixed(2)},${yFor(0).toFixed(2)} Z`;

  const labelIndexes: number[] = [];
  const labelCount = Math.min(6, series.length);
  for (let index = 0; index < labelCount; index += 1) {
    const seriesIndex =
      labelCount === 1 ? 0 : Math.round((index / (labelCount - 1)) * (series.length - 1));
    if (!labelIndexes.includes(seriesIndex)) labelIndexes.push(seriesIndex);
  }

  const totalHuman = series.reduce((sum, point) => sum + point.humanPageviews, 0);
  const totalBots = series.reduce((sum, point) => sum + point.botPageviews, 0);
  const showPoints = series.length <= 31;

  return (
    <Box>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label="Daily pageviews for people compared with bot hits"
        style={{ width: "100%", height: "auto", display: "block" }}
      >
        {scale.ticks.map((tick) => {
          const y = yFor(tick);
          return (
            <g key={tick}>
              <line
                x1={left}
                x2={width - right}
                y1={y}
                y2={y}
                stroke={gridColor}
                strokeWidth={1}
                strokeDasharray={tick === 0 ? undefined : "3 3"}
              />
              <text x={left - 8} y={y + 3} textAnchor="end" fontSize="10" fill={textColor}>
                {formatNumber(tick)}
              </text>
            </g>
          );
        })}

        <path d={areaPath("humanPageviews")} fill={humanColor} opacity={0.08} />
        <path d={areaPath("botPageviews")} fill={botColor} opacity={0.08} />
        <path
          d={linePath("humanPageviews")}
          fill="none"
          stroke={humanColor}
          strokeWidth={2.5}
          strokeLinejoin="round"
          strokeLinecap="round"
        />
        <path
          d={linePath("botPageviews")}
          fill="none"
          stroke={botColor}
          strokeWidth={2}
          strokeLinejoin="round"
          strokeLinecap="round"
        />

        {showPoints
          ? series.map((point, index) => (
              <g key={point.day}>
                <circle
                  cx={xFor(index)}
                  cy={yFor(point.humanPageviews)}
                  r={2.5}
                  fill={humanColor}
                >
                  <title>
                    {point.day}: {formatNumber(point.humanPageviews)} people pageviews
                  </title>
                </circle>
                <circle
                  cx={xFor(index)}
                  cy={yFor(point.botPageviews)}
                  r={2.5}
                  fill={botColor}
                >
                  <title>
                    {point.day}: {formatNumber(point.botPageviews)} bot hits
                  </title>
                </circle>
              </g>
            ))
          : null}

        {labelIndexes.map((index) => (
          <text
            key={series[index].day}
            x={xFor(index)}
            y={height - 8}
            textAnchor={
              index === 0 && series.length > 1
                ? "start"
                : index === series.length - 1 && series.length > 1
                  ? "end"
                  : "middle"
            }
            fontSize="10"
            fill={textColor}
          >
            {shortDay(series[index].day)}
          </text>
        ))}
      </svg>

      <Flex gap={4} marginTop={2} wrap="wrap">
        <Flex gap={2} alignItems="center">
          <Box
            hasRadius
            style={{ width: 10, height: 10, background: humanColor, borderRadius: "50%" }}
          />
          <Typography variant="pi" textColor="neutral600">
            People ({formatNumber(totalHuman)})
          </Typography>
        </Flex>
        <Flex gap={2} alignItems="center">
          <Box
            hasRadius
            style={{ width: 10, height: 10, background: botColor, borderRadius: "50%" }}
          />
          <Typography variant="pi" textColor="neutral600">
            Bots ({formatNumber(totalBots)})
          </Typography>
        </Flex>
      </Flex>
    </Box>
  );
}

function CrawlerList({ rows }: { rows: BotCrawlerRow[] }) {
  if (rows.length === 0) {
    return <EmptyHint>No crawlers identified in this range.</EmptyHint>;
  }

  return (
    <Box>
      {rows.map((row) => (
        <Flex
          key={`${row.name}:${row.category}`}
          justifyContent="space-between"
          alignItems="center"
          gap={2}
          paddingTop={2}
          paddingBottom={2}
          style={{ borderBottom: `1px solid rgba(0,0,0,0.04)` }}
        >
          <Box style={{ minWidth: 0, flex: 1 }}>
            <Typography
              tag="p"
              variant="pi"
              fontWeight="semiBold"
              textColor="neutral800"
              ellipsis
              title={row.name}
            >
              {row.name}
            </Typography>
            <Typography tag="p" variant="pi" textColor="neutral500">
              {formatNumber(row.paths)} {row.paths === 1 ? "path" : "paths"}
            </Typography>
          </Box>
          <Flex gap={2} alignItems="center" style={{ flexShrink: 0 }}>
            <Badge variant={row.category === "ai" ? "warning" : "neutral"} size="S">
              {botCategoryShortLabel(row.category)}
            </Badge>
            <Typography
              variant="pi"
              textColor="neutral800"
              style={{ minWidth: 44, textAlign: "right" }}
            >
              {formatNumber(row.pageviews)}
            </Typography>
          </Flex>
        </Flex>
      ))}
    </Box>
  );
}

function Toolbar({
  report,
  days,
  onDaysChange,
  onRefresh,
}: {
  report: AnalyticsReport;
  days: string;
  onDaysChange: (days: string) => void;
  onRefresh: () => void;
}) {
  return (
    <Box background="neutral0" hasRadius shadow="tableShadow" padding={4}>
      <Flex justifyContent="space-between" alignItems="flex-end" wrap="wrap" gap={3}>
        <Flex gap={4} alignItems="flex-end" wrap="wrap">
          <Box width="16rem" maxWidth="100%">
            <Field.Root name="analytics-days">
              <Field.Label>Date range</Field.Label>
              <SingleSelect
                aria-label="Date range"
                value={days}
                onChange={(value: string | number) => onDaysChange(String(value))}
              >
                {RANGE_OPTIONS.map((option) => (
                  <SingleSelectOption key={option.value} value={option.value}>
                    {option.label}
                  </SingleSelectOption>
                ))}
              </SingleSelect>
            </Field.Root>
          </Box>
          <Box>
            <Typography tag="p" variant="pi" textColor="neutral600">
              Showing
            </Typography>
            <Typography tag="p" variant="omega" fontWeight="semiBold">
              {formatDay(report.range.from)} – {formatDay(report.range.to)}
            </Typography>
            <Typography tag="p" variant="pi" textColor="neutral500">
              {report.range.timezone} · generated {new Date(report.generatedAt).toLocaleTimeString()}
            </Typography>
          </Box>
        </Flex>
        <Button type="button" variant="secondary" startIcon={<ArrowClockwise />} onClick={onRefresh}>
          Refresh
        </Button>
      </Flex>
    </Box>
  );
}

function AnalyticsContent({
  report,
  days,
  onDaysChange,
  onRefresh,
}: {
  report: AnalyticsReport;
  days: string;
  onDaysChange: (days: string) => void;
  onRefresh: () => void;
}) {
  const { totals } = report;
  const hasTraffic = totals.pageviews > 0;

  const referrerRows: BarRow[] = report.human.referrers.map((row) => ({
    key: row.host,
    label: row.host,
    pageviews: row.pageviews,
    visitors: row.visitors,
  }));
  const countryRows: BarRow[] = report.human.countries.map((row) => ({
    key: row.country,
    label: countryName(row.country),
    pageviews: row.pageviews,
    visitors: row.visitors,
  }));
  const campaignRows: BarRow[] = report.human.campaigns.map((row: CampaignRow) => ({
    key: `${row.source}|${row.medium}|${row.campaign}`,
    label: campaignLabel(row),
    pageviews: row.pageviews,
    visitors: row.visitors,
  }));
  const deviceRows: BarRow[] = report.human.devices.map((row) => ({
    key: row.label,
    label: displayLabel(row.label),
    pageviews: row.pageviews,
    visitors: row.visitors,
  }));
  const browserRows: BarRow[] = report.human.browsers.map((row) => ({
    key: row.label,
    label: displayLabel(row.label),
    pageviews: row.pageviews,
    visitors: row.visitors,
  }));
  const osRows: BarRow[] = report.human.os.map((row) => ({
    key: row.label,
    label: displayLabel(row.label),
    pageviews: row.pageviews,
    visitors: row.visitors,
  }));
  const languageRows: BarRow[] = report.human.languages.map((row) => ({
    key: row.locale,
    label: languageName(row.locale),
    pageviews: row.pageviews,
    visitors: row.visitors,
  }));
  const botCategoryRows: BarRow[] = report.bots.categories.map((row) => ({
    key: row.category,
    label: botCategoryLabel(row.category),
    pageviews: row.pageviews,
  }));
  const botPageRows: BarRow[] = report.bots.pages.map((row) => ({
    key: row.path,
    label: row.path,
    pageviews: row.pageviews,
  }));

  return (
    <>
      <Box background="primary100" hasRadius padding={4}>
        <Typography tag="p" variant="pi" textColor="neutral800">
          This page is available to every Strapi admin and shows aggregate, cookieless traffic
          recorded by the site server. Analytics sets no cookies and stores no IP addresses, full
          referrer URLs, or query strings. Visitors are counted once per day and sessions in
          approximate 30-minute buckets; bots and AI crawlers are reported separately below.
        </Typography>
      </Box>

      <Box marginTop={4}>
        <Toolbar
          report={report}
          days={days}
          onDaysChange={onDaysChange}
          onRefresh={onRefresh}
        />
      </Box>

      {!hasTraffic ? (
        <Box
          background="neutral0"
          hasRadius
          shadow="tableShadow"
          padding={5}
          marginTop={4}
        >
          <Typography tag="p" variant="omega" fontWeight="semiBold">
            No traffic recorded in this range.
          </Typography>
          <Typography tag="p" variant="pi" textColor="neutral600" marginTop={1}>
            New pageviews appear after the Next.js proxy forwards them to Strapi. Check that
            ANALYTICS_ENABLED is true and both services share ANALYTICS_INGEST_SECRET.
          </Typography>
        </Box>
      ) : null}

      <Flex wrap="wrap" gap={3} marginTop={4} alignItems="stretch">
        <SummaryCard
          label="People pageviews"
          value={formatNumber(totals.humanPageviews)}
          hint={`${formatPercent(totals.humanPageviews, totals.pageviews)} of ${formatNumber(totals.pageviews)} pageviews`}
        />
        <SummaryCard
          label="Visitors"
          value={formatNumber(totals.humanVisitors)}
          hint="Unique per day; not across days"
        />
        <SummaryCard
          label="Sessions"
          value={formatNumber(totals.humanSessions)}
          hint="Approximate 30-minute buckets"
        />
        <SummaryCard
          label="Bot hits"
          value={formatNumber(totals.botPageviews)}
          hint={`${formatPercent(totals.botPageviews, totals.pageviews)} of all pageviews`}
        />
        <SummaryCard
          label="AI crawler hits"
          value={formatNumber(totals.aiBotPageviews)}
          hint={`${formatPercent(totals.aiBotPageviews, totals.botPageviews)} of bot hits`}
        />
      </Flex>

      <Box marginTop={4}>
        <Panel
          title="Daily traffic"
          subtitle="People pageviews and all bot hits per report day"
          width="1 1 100%"
        >
          <DailyChart series={report.series} />
        </Panel>
      </Box>

      <Box marginTop={6}>
        <Typography tag="h2" variant="beta" marginBottom={2}>
          Bots & AI crawlers
        </Typography>
        <Typography variant="pi" textColor="neutral600" marginBottom={4}>
          Bots are excluded from the people breakdowns below. AI assistant crawlers are shown
          as a separate category.
        </Typography>
        <Flex wrap="wrap" gap={4} alignItems="stretch">
          <Panel title="Bot overview" subtitle="Share of all recorded requests">
            <Flex gap={4} wrap="wrap" marginBottom={4}>
              <Box>
                <Typography tag="p" variant="pi" textColor="neutral600">
                  Bot hits
                </Typography>
                <Typography tag="p" variant="beta">
                  {formatNumber(report.bots.pageviews)}
                </Typography>
                <Typography tag="p" variant="pi" textColor="neutral500">
                  {formatPercent(report.bots.pageviews, totals.pageviews)} of traffic
                </Typography>
              </Box>
              <Box>
                <Typography tag="p" variant="pi" textColor="neutral600">
                  AI crawler hits
                </Typography>
                <Typography tag="p" variant="beta">
                  {formatNumber(report.bots.aiPageviews)}
                </Typography>
                <Typography tag="p" variant="pi" textColor="neutral500">
                  {formatPercent(report.bots.aiPageviews, report.bots.pageviews)} of bot hits
                </Typography>
              </Box>
            </Flex>
            <BreakdownBars rows={botCategoryRows} empty="No bot hits in this range." />
          </Panel>

          <Panel title="Top crawlers" subtitle="Detected bots and AI crawlers">
            <CrawlerList rows={report.bots.crawlers} />
          </Panel>

          <Panel title="Pages crawled most" subtitle="Bot hits per path">
            <BreakdownBars rows={botPageRows} empty="No bot pageviews in this range." />
          </Panel>
        </Flex>
      </Box>

      <Box marginTop={6}>
        <Typography tag="h2" variant="beta" marginBottom={2}>
          People
        </Typography>
        <Typography variant="pi" textColor="neutral600" marginBottom={4}>
          Human pageviews only, with detected bots and crawlers excluded.
        </Typography>
        <Flex wrap="wrap" gap={4} alignItems="stretch">
          <Panel title="Top pages" subtitle="Paths people viewed most" width="1 1 34rem">
            <TopPagesTable rows={report.human.pages} />
          </Panel>
          <Panel title="Referrers" subtitle="External hostnames only">
            <BreakdownBars rows={referrerRows} empty="No external referrers in this range." />
          </Panel>
          <Panel title="Countries" subtitle="Country only, from IP address">
            <BreakdownBars rows={countryRows} empty="No country data in this range." />
          </Panel>
          <Panel title="Campaigns" subtitle="UTM source / medium / campaign">
            <BreakdownBars rows={campaignRows} empty="No UTM campaigns in this range." />
          </Panel>
          <Panel title="Devices" subtitle="Parsed from the request User-Agent">
            <BreakdownBars rows={deviceRows} empty="No device data in this range." />
          </Panel>
          <Panel title="Browsers" subtitle="Parsed from the request User-Agent">
            <BreakdownBars rows={browserRows} empty="No browser data in this range." />
          </Panel>
          <Panel title="Operating systems" subtitle="Parsed from the request User-Agent">
            <BreakdownBars rows={osRows} empty="No operating system data in this range." />
          </Panel>
          <Panel title="Languages" subtitle="Primary language from Accept-Language">
            <BreakdownBars rows={languageRows} empty="No language data in this range." />
          </Panel>
        </Flex>
      </Box>

      <Typography tag="p" variant="pi" textColor="neutral500" marginTop={5}>
        Country data by DB-IP (CC BY 4.0). Visitor hashes rotate daily, so a returning visitor on
        another day is counted again.
      </Typography>
    </>
  );
}

export default function AnalyticsPage() {
  const { get } = useFetchClient();
  const [days, setDays] = React.useState(DEFAULT_RANGE_DAYS);
  const [reloadToken, setReloadToken] = React.useState(0);
  const [state, setState] = React.useState<PageState>({ status: "loading" });

  React.useEffect(() => {
    let cancelled = false;
    setState({ status: "loading" });

    get<ReportResponse>("/analytics/report", { params: { days } })
      .then((response) => {
        if (cancelled) return;
        setState({ status: "ready", report: response.data.data });
      })
      .catch((error) => {
        if (cancelled) return;
        setState({
          status: "error",
          statusCode: error?.response?.status,
        });
      });

    return () => {
      cancelled = true;
    };
  }, [get, days, reloadToken]);

  if (state.status === "loading") {
    return <Page.Loading>Loading traffic analytics.</Page.Loading>;
  }

  if (state.status === "error") {
    if (state.statusCode === 403) {
      return <Page.NoPermissions />;
    }
    return <Page.Error />;
  }

  return (
    <Page.Main>
      <Page.Title>Traffic analytics</Page.Title>
      <Layouts.Header
        title="Traffic analytics"
        subtitle="Cookieless, server-side pageviews from the public site."
      />
      <Layouts.Content>
        <AnalyticsContent
          report={state.report}
          days={days}
          onDaysChange={setDays}
          onRefresh={() => setReloadToken((token) => token + 1)}
        />
      </Layouts.Content>
    </Page.Main>
  );
}
