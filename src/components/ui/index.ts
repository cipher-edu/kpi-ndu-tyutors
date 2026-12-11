/**
 * UI kit (F1) — `import { … } from "@/components/ui"`. API hujjati: docs/board/F1.md, spesifikatsiya: docs/DESIGN.md §7.
 * Server-xavfsiz (hook'siz): Button, ButtonLink, IconButton, Badge, StatusPill, Card, StatCard, StatGrid, Input, Textarea,
 * FieldRow, Select, Chip, FilterChips, Table, Skeleton*, Alert, PageHeader, LinkTabs, Avatar, Spinner, Icon.
 * Client: Tabs/TabPanel, Drawer, Modal, ToastProvider/useToast, EmptyState, UiStringsProvider/useUiStrings.
 * 2-qism (Sprint 1) — server-xavfsiz: Progress, KpiRing, Donut, BarChart, Legend, kpi/zone/chart/csv/listQuery yordamchilari;
 * client: DataTable, Pagination, ChartCard.
 */
export { cn } from "./cn";
export { Icon, iconNames, type IconName, type IconProps } from "./icons";
export { Spinner } from "./Spinner";
export { Button, ButtonLink, IconButton, buttonClasses, type ButtonProps, type ButtonLinkProps, type IconButtonProps, type ButtonVariant, type ButtonSize, type ButtonShape } from "./Button";
export { Badge, StatusPill, type BadgeProps, type StatusPillProps, type BadgeVariant, type BadgeSize } from "./Badge";
export { STATUS_TONES, statusDef, type Tone, type StatusDef, type StatusDomain, type StatusOf } from "./status";
export { Card, StatCard, StatGrid, type CardProps, type StatCardProps, type StatTone } from "./Card";
export { Input, Textarea, FieldRow, controlClasses, type InputProps, type TextareaProps, type FieldRowProps, type FieldControlProps, type ControlSize } from "./Input";
export { Select, type SelectProps, type SelectOption, type SelectOptionGroup } from "./Select";
export { Chip, FilterChips, type ChipProps, type FilterChipsProps, type FilterChipOption } from "./Chip";
export { Tabs, TabPanel, type TabsProps, type TabItem } from "./Tabs";
export { LinkTabs, type LinkTabsProps, type LinkTabItem } from "./LinkTabs";
export { Table, type TableProps, type Column, type SortState } from "./Table";
export { Drawer, Modal, type DrawerProps, type ModalProps } from "./Drawer";
export { ToastProvider, useToast, type ToastApi, type ToastInput, type ToastTone } from "./Toast";
export { Skeleton, SkeletonCard, SkeletonTable, type SkeletonProps } from "./Skeleton";
export { EmptyState, type EmptyStateProps, type EmptyVariant } from "./EmptyState";
export { Alert, type AlertProps, type AlertTone } from "./Alert";
export { PageHeader, type PageHeaderProps } from "./PageHeader";
export { Avatar, initials, type AvatarSize } from "./Avatar";
export { UiStringsProvider, useUiStrings, useLocale } from "./i18n";
export { uiStringsFor, uiStringsUz, uiStringsCyrl, LOCALES, LANG_COOKIE, isLocale, htmlLang, type Locale, type UiStrings } from "./strings";
export { formatNumber, formatScore, formatPercent, formatDate, formatDateTime, formatRelative, formatFileSize, TZ, EMPTY } from "./format";
export { Progress, type ProgressProps } from "./Progress";
export { KpiRing, type KpiRingProps } from "./KpiRing";
export { KPI_CATEGORY, KPI_TIER_VAR, kpiCategory, type KpiTier, type KpiCategoryCode, type KpiCategoryDef } from "./kpi";
export { zoneOf, ZONE_DEFAULTS, ZONE_VAR, type Zone, type ZoneThresholds } from "./zone";
export { DataTable, type DataTableProps, type DataColumn } from "./DataTable";
export { Pagination, pageWindow, type PaginationProps } from "./Pagination";
export { parseListQuery, parseSort, sortParam, withQuery, PAGE_SIZES, DEFAULT_PAGE_SIZE, type ListQuery } from "./listQuery";
export { toCsv, csvEscape, csvFilename, downloadCsv, type CsvCell } from "./csv";
export { ChartCard, type ChartCardProps, type ChartTable } from "./ChartCard";
export { Donut, type DonutProps } from "./Donut";
export { BarChart, type BarChartProps, type BarDatum, type BarSeries } from "./BarChart";
export { Legend, type LegendItem } from "./Legend";
export { chartSlot, colorFor, niceTicks, collapseOther, CHART_SLOTS, CHART_OTHER, type ChartDatum } from "./chart";
