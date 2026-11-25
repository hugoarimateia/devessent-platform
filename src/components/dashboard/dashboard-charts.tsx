"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowRight, ArrowUpRight, Package } from "lucide-react";
import { InfoTooltip } from "@/components/ui/info-tooltip";
import type { RetailCategoryDistributionItem } from "@/modules/retail/types/retail.types";

/**
 * Contrato preparado para métricas comerciais expandidas.
 * Nunca exibe valores fictícios enquanto `available` for falso.
 */
export interface FutureCommerceMetricsContract {
  ordersCount?: number;
  revenueCents?: number;
  available: boolean;
}

interface CategoryDistributionChartProps {
  items: RetailCategoryDistributionItem[];
  totalProducts: number;
  retailActive: boolean;
}

/**
 * Gráfico de Barras Vertical V4 — Distribuição Real de Produtos por Categoria.
 * - Direção visual 06 (Dark) e 07 (Light): grades pontilhadas sutis, barras
 *   com cantos arredondados e gradiente lilás-violeta de alto contraste em ambos os temas.
 */
export function CategoryDistributionChart({
  items,
  totalProducts,
  retailActive,
}: CategoryDistributionChartProps) {
  const [hoveredIdx, setHoveredIdx] = React.useState<number | null>(null);
  const topItems = React.useMemo(() => items.slice(0, 7), [items]);
  const maxValue = React.useMemo(
    () => Math.max(1, ...topItems.map((i) => i.productCount)),
    [topItems]
  );

  const yTicks = React.useMemo(() => {
    const mid = Math.ceil(maxValue / 2);
    return [maxValue, mid, 0];
  }, [maxValue]);

  return (
    <section
      aria-label="Distribuição de produtos por categoria"
      className="rounded-2xl border border-surface-border bg-surface p-5 sm:p-6 flex flex-col justify-between gap-5 shadow-[var(--shadow-card)] overflow-hidden"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 space-y-0.5">
          <div className="flex items-center gap-2">
            <h3 className="font-display text-base font-bold text-foreground tracking-[-0.02em] truncate">
              Produtos por Categoria
            </h3>
            <InfoTooltip
              label="Sobre o gráfico de categorias"
              content="Exibe a contagem real de produtos vinculados a cada categoria ativa do estabelecimento."
            />
          </div>
          <p className="text-xs text-foreground-muted truncate">
            Distribuição real do catálogo ativo ·{" "}
            <span className="tabular-nums font-medium text-foreground">
              {totalProducts} {totalProducts === 1 ? "item" : "itens"}
            </span>
          </p>
        </div>

        <Link
          href="/dashboard/retail/categorias"
          prefetch={false}
          className="inline-flex items-center gap-1 text-xs font-semibold text-accent hover:underline shrink-0"
        >
          <span>Ver categorias</span>
          <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
        </Link>
      </div>

      {!retailActive ? (
        <div className="py-10 text-center space-y-2">
          <p className="text-xs font-medium text-foreground-muted">
            Módulo Retail desativado nesta unidade.
          </p>
          <Link
            href="/dashboard/retail"
            prefetch={false}
            className="inline-flex items-center gap-1 text-xs font-semibold text-accent hover:underline"
          >
            <span>Acessar painel Retail</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      ) : topItems.length === 0 ? (
        <div className="py-10 text-center space-y-2">
          <Package className="w-7 h-7 mx-auto text-foreground-muted/40" aria-hidden="true" />
          <p className="text-xs font-medium text-foreground-muted">
            Nenhuma categoria ativa cadastrada ainda.
          </p>
          <Link
            href="/dashboard/retail/categorias"
            prefetch={false}
            className="inline-flex items-center gap-1 text-xs font-semibold text-accent hover:underline"
          >
            <span>Criar primeira categoria</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      ) : (
        <div className="space-y-3">
          {/* Barra informativa fixa de leitura interativa sem sobrepor barras */}
          <div className="h-6 flex items-center justify-between text-[11px]">
            {hoveredIdx !== null && topItems[hoveredIdx] ? (
              <div className="inline-flex items-center gap-2 px-2.5 py-0.5 rounded-full bg-surface-muted border border-surface-border text-foreground font-medium">
                <span className="w-2 h-2 rounded-full bg-accent" />
                <span className="truncate max-w-[180px]">{topItems[hoveredIdx].name}:</span>
                <strong className="font-mono tabular-nums">
                  {topItems[hoveredIdx].productCount}{" "}
                  {topItems[hoveredIdx].productCount === 1 ? "produto" : "produtos"}
                </strong>
              </div>
            ) : (
              <span className="text-foreground-muted">
                Passe o cursor ou navegue nas barras para detalhar
              </span>
            )}
            <span className="font-mono text-[10.5px] text-foreground-muted tabular-nums">
              Máx: {maxValue}
            </span>
          </div>

          {/* Área do gráfico com eixo Y tabular + linhas horizontais sutis */}
          <div className="flex gap-3 items-stretch">
            <div className="flex flex-col justify-between text-[10.5px] font-mono text-foreground-muted tabular-nums pb-7 pt-2 text-right w-7 shrink-0">
              {yTicks.map((tick, i) => (
                <span key={i}>{tick}</span>
              ))}
            </div>

            <div className="flex-1 min-w-0">
              <div className="relative h-[168px] border-b border-surface-border">
                {/* Linhas horizontais pontilhadas de guia */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 flex flex-col justify-between py-2"
                >
                  <div className="border-t border-dashed border-surface-border/75" />
                  <div className="border-t border-dashed border-surface-border/75" />
                  <div className="border-t border-transparent" />
                </div>

                <div
                  className="relative z-10 grid gap-2 sm:gap-3.5 items-end h-full pt-3"
                  style={{
                    gridTemplateColumns: `repeat(${Math.max(topItems.length, 1)}, minmax(0, 1fr))`,
                  }}
                >
                  {topItems.map((item, idx) => {
                    const ratio = item.productCount > 0 ? item.productCount / maxValue : 0;
                    const heightPct =
                      item.productCount > 0 ? Math.max(16, Math.round(ratio * 100)) : 5;
                    const isActive = hoveredIdx === idx;

                    return (
                      <button
                        key={item.categoryId}
                        type="button"
                        onMouseEnter={() => setHoveredIdx(idx)}
                        onMouseLeave={() => setHoveredIdx(null)}
                        onFocus={() => setHoveredIdx(idx)}
                        onBlur={() => setHoveredIdx(null)}
                        aria-label={`${item.name}: ${item.productCount} produtos`}
                        className="group h-full flex flex-col items-center justify-end gap-1.5 focus-visible:outline-none cursor-pointer"
                      >
                        <span
                          className={`font-mono text-[10.5px] tabular-nums transition-opacity ${
                            isActive
                              ? "text-foreground font-bold opacity-100"
                              : "text-foreground-muted opacity-85"
                          }`}
                        >
                          {item.productCount}
                        </span>
                        <div
                          className={`w-full max-w-[46px] rounded-t-xl transition-all duration-200 ${
                            item.productCount === 0
                              ? "bg-surface-muted border border-surface-border"
                              : isActive
                              ? "bg-gradient-to-b from-[#D5B8FF] via-[#B788FF] to-[#713AC7] ring-2 ring-accent/45 shadow-[0_8px_20px_-6px_rgba(113,58,199,0.5)]"
                              : "bg-gradient-to-b from-[#C7A1FF] via-[#9E6DF5] to-[#713AC7] dark:from-[#D2B3FF] dark:via-[#AC7AF9] dark:to-[#6937BA]"
                          }`}
                          style={{ height: `${heightPct}%` }}
                        />
                      </button>
                    );
                  })}
                </div>
              </div>

              <div
                className="grid gap-2 sm:gap-3.5 pt-2.5"
                style={{
                  gridTemplateColumns: `repeat(${Math.max(topItems.length, 1)}, minmax(0, 1fr))`,
                }}
              >
                {topItems.map((item, idx) => (
                  <span
                    key={item.categoryId}
                    title={item.name}
                    className={`text-[11px] text-center truncate px-0.5 ${
                      hoveredIdx === idx
                        ? "text-foreground font-semibold"
                        : "text-foreground-muted"
                    }`}
                  >
                    {item.name}
                  </span>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

interface StatusSlice {
  label: string;
  count: number;
  color: string;
}

interface CatalogStatusDonutChartProps {
  title: string;
  subtitle: string;
  centerLabel: string;
  slices: StatusSlice[];
  href?: string;
  tooltip: string;
}

/**
 * Gráfico Donut V4.3 — Distribuição Real com Layout Container-Responsive (Zero Corte na Legenda).
 */
export function CatalogStatusDonutChart({
  title,
  subtitle,
  centerLabel,
  slices,
  href,
  tooltip,
}: CatalogStatusDonutChartProps) {
  const [hoveredIdx, setHoveredIdx] = React.useState<number | null>(null);
  const total = slices.reduce((acc, s) => acc + s.count, 0);
  const radius = 46;
  const circumference = 2 * Math.PI * radius;

  let cumulativeOffset = 0;

  return (
    <section
      aria-label={title}
      className="rounded-2xl border border-surface-border bg-surface p-5 sm:p-6 flex flex-col justify-between gap-5 shadow-[var(--shadow-card)] overflow-hidden"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 space-y-0.5">
          <div className="flex items-center gap-2">
            <h3 className="font-display text-base font-bold text-foreground tracking-[-0.02em] truncate">
              {title}
            </h3>
            <InfoTooltip label={`Sobre ${title}`} content={tooltip} />
          </div>
          <p className="text-xs text-foreground-muted truncate">{subtitle}</p>
        </div>

        {href && (
          <Link
            href={href}
            prefetch={false}
            aria-label={`Ver detalhes de ${title}`}
            className="inline-flex items-center gap-1 text-xs font-semibold text-accent hover:underline shrink-0"
          >
            <span>Detalhes</span>
            <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
          </Link>
        )}
      </div>

      {total === 0 ? (
        <div className="py-10 text-center space-y-1.5">
          <p className="text-xs font-medium text-foreground-muted">
            Sem itens registrados para exibir a distribuição.
          </p>
        </div>
      ) : (
        <div className="de-donut-body w-full">
          <div className="de-donut-grid">
            <div className="relative w-[136px] h-[136px] shrink-0">
              <svg viewBox="0 0 124 124" className="w-full h-full -rotate-90">
                <circle
                  cx="62"
                  cy="62"
                  r={radius}
                  fill="none"
                  stroke="currentColor"
                  className="text-surface-muted"
                  strokeWidth="18"
                />
                {slices.map((slice, idx) => {
                  if (slice.count <= 0) return null;
                  const pct = slice.count / total;
                  const dashLength = pct * circumference;
                  const dashOffset = -cumulativeOffset;
                  cumulativeOffset += dashLength;
                  const isHighlighted = hoveredIdx === idx;
                  const isDimmed = hoveredIdx !== null && hoveredIdx !== idx;

                  return (
                    <circle
                      key={slice.label}
                      cx="62"
                      cy="62"
                      r={radius}
                      fill="none"
                      stroke={slice.color}
                      strokeWidth={isHighlighted ? "20.5" : "18"}
                      strokeDasharray={`${dashLength} ${circumference}`}
                      strokeDashoffset={dashOffset}
                      strokeOpacity={isDimmed ? 0.35 : 1}
                      onMouseEnter={() => setHoveredIdx(idx)}
                      onMouseLeave={() => setHoveredIdx(null)}
                      className="transition-all duration-200 cursor-pointer"
                    />
                  );
                })}
              </svg>
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center px-3">
                <span className="font-display text-2xl font-bold text-foreground tabular-nums leading-none">
                  {hoveredIdx !== null && slices[hoveredIdx]
                    ? slices[hoveredIdx].count
                    : total}
                </span>
                <span className="text-[11px] text-foreground-muted mt-1 truncate max-w-full">
                  {hoveredIdx !== null && slices[hoveredIdx]
                    ? slices[hoveredIdx].label
                    : centerLabel}
                </span>
              </div>
            </div>

            <ul className="w-full min-w-0 flex-1 space-y-2 text-xs">
              {slices.map((slice, idx) => {
                const pct = total > 0 ? Math.round((slice.count / total) * 100) : 0;
                const isActive = hoveredIdx === idx;
                return (
                  <li
                    key={slice.label}
                    onMouseEnter={() => setHoveredIdx(idx)}
                    onMouseLeave={() => setHoveredIdx(null)}
                    className={`flex items-center justify-between gap-2.5 px-2.5 py-1.5 rounded-xl border transition-colors ${
                      isActive
                        ? "border-accent/40 bg-surface-muted/75"
                        : "border-transparent hover:bg-surface-muted/45"
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: slice.color }}
                        aria-hidden="true"
                      />
                      <span className="text-foreground font-medium truncate">
                        {slice.label}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 font-mono text-[11px] shrink-0 tabular-nums">
                      <span className="font-bold text-foreground">{slice.count}</span>
                      <span className="px-1.5 py-0.5 rounded-md bg-surface-muted border border-surface-border text-foreground-muted text-[10.5px]">
                        {pct}%
                      </span>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      )}
    </section>
  );
}
