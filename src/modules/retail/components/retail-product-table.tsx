"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter, usePathname, useSearchParams } from "next/navigation";
import {
  Package,
  Search,
  Plus,
  Edit,
} from "lucide-react";
import type {
  RetailCategory,
  RetailProductWithDetails,
} from "../types";
import { ProductInvariants } from "../domain/product-invariants";
import {
  publishProductAction,
  archiveProductAction,
} from "../actions/retail-product.actions";
import { DataTable } from "@/components/ui/data-table";
import { StatusBadge } from "@/components/ui/status-badge";
import { EmptyState } from "@/components/ui/empty-state";
import { AlertBanner } from "@/components/ui/alert-banner";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Button } from "@/components/ui/button";

interface RetailProductTableProps {
  tenantId: string;
  currency: string;
  products: RetailProductWithDetails[];
  categories: RetailCategory[];
  totalCount: number;
  page: number;
  pageSize: number;
  totalPages: number;
  currentStatus: string;
  currentCategory: string;
  currentSearch: string;
  userRole: string;
}

export function RetailProductTable({
  tenantId,
  currency,
  products,
  categories,
  totalCount,
  page,
  pageSize: _pageSize,
  totalPages,
  currentStatus,
  currentCategory,
  currentSearch,
  userRole,
}: RetailProductTableProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const [search, setSearch] = React.useState(currentSearch);
  const [loadingAction, setLoadingAction] = React.useState<string | null>(null);
  const [feedback, setFeedback] = React.useState<{ text: string; error?: boolean } | null>(null);

  const canWrite = userRole === "owner" || userRole === "manager" || userRole === "platform_admin";

  const updateFilters = (params: Record<string, string | null>) => {
    const next = new URLSearchParams(searchParams?.toString() || "");
    for (const [k, v] of Object.entries(params)) {
      if (!v || v === "all") {
        next.delete(k);
      } else {
        next.set(k, v);
      }
    }
    next.set("page", "1");
    router.push(`${pathname}?${next.toString()}`);
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    updateFilters({ search: search.trim() || null });
  };

  const handlePublish = async (productId: string) => {
    setLoadingAction(productId);
    setFeedback(null);
    const res = await publishProductAction(tenantId, productId);
    setLoadingAction(null);
    if (!res.success) {
      setFeedback({ text: res.error || "Não foi possível publicar o produto. Tente novamente.", error: true });
    } else {
      setFeedback({ text: "Produto publicado com sucesso." });
      router.refresh();
    }
  };

  const handleArchive = async (productId: string) => {
    setLoadingAction(productId);
    setFeedback(null);
    const res = await archiveProductAction(tenantId, productId);
    setLoadingAction(null);
    if (!res.success) {
      setFeedback({ text: res.error || "Não foi possível arquivar o produto. Tente novamente.", error: true });
    } else {
      setFeedback({ text: "Produto arquivado com sucesso." });
      router.refresh();
    }
  };

  const hasActiveFilters = Boolean(
    currentSearch.trim() || currentStatus !== "all" || currentCategory !== "all"
  );

  return (
    <div className="space-y-4">
      {/* Barra de Filtros e Busca */}
      <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3 bg-surface p-4 rounded-2xl border border-surface-border shadow-[var(--shadow-card)]">
        <search className="flex-1 lg:max-w-md">
          <form onSubmit={handleSearchSubmit} className="relative">
            <Search className="w-4 h-4 text-foreground-muted absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
            <Input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar por nome ou código..."
              aria-label="Buscar produtos no catálogo"
              className="pl-10"
            />
          </form>
        </search>

        <div className="flex flex-wrap items-center gap-2">
          {/* Filtro de Categoria */}
          <Select
            value={currentCategory}
            onChange={(e) => updateFilters({ categoryId: e.target.value })}
            aria-label="Filtrar por categoria"
            className="w-full sm:w-auto sm:min-w-[180px]"
          >
            <option value="all">Todas as categorias</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>

          {/* Filtro de Status */}
          <Select
            value={currentStatus}
            onChange={(e) => updateFilters({ status: e.target.value })}
            aria-label="Filtrar por situação do produto"
            className="w-full sm:w-auto sm:min-w-[170px]"
          >
            <option value="all">Todas as situações</option>
            <option value="published">Publicados</option>
            <option value="draft">Rascunhos</option>
            <option value="archived">Arquivados</option>
          </Select>

          {canWrite && (
            <Link
              href="/dashboard/retail/produtos/novo"
              prefetch={false}
              className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 rounded-xl text-xs sm:text-sm font-semibold bg-accent text-accent-foreground shadow-sm hover:opacity-95 transition-opacity shrink-0"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span>Novo produto</span>
            </Link>
          )}
        </div>
      </div>

      {feedback && (
        <AlertBanner
          variant={feedback.error ? "error" : "success"}
          title={feedback.error ? "Não foi possível concluir" : "Alteração registrada"}
          onDismiss={() => setFeedback(null)}
        >
          {feedback.text}
        </AlertBanner>
      )}

      {/* Tabela de Produtos */}
      <div className="rounded-2xl bg-surface border border-surface-border overflow-hidden shadow-[var(--shadow-card)]">
        {products.length === 0 ? (
          <EmptyState
            embedded
            icon={<Package className="w-5 h-5" aria-hidden="true" />}
            title={hasActiveFilters ? "Nenhum produto encontrado" : "Seu catálogo começa aqui."}
            description={
              hasActiveFilters
                ? "Tente ajustar os termos da busca ou limpar os filtros aplicados."
                : "Cadastre produtos para organizar seu catálogo e começar a vender."
            }
            action={
              hasActiveFilters ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setSearch("");
                    updateFilters({ search: null, status: null, categoryId: null });
                  }}
                >
                  Limpar filtros
                </Button>
              ) : canWrite ? (
                <Link
                  href="/dashboard/retail/produtos/novo"
                  prefetch={false}
                  className="inline-flex items-center gap-1.5 min-h-[38px] px-4 rounded-xl bg-accent text-accent-foreground text-xs font-semibold hover:opacity-95 transition-opacity"
                >
                  <Plus className="w-4 h-4" aria-hidden="true" />
                  <span>Cadastrar produto</span>
                </Link>
              ) : undefined
            }
          />
        ) : (
          <DataTable embedded ariaLabel="Lista de produtos do catálogo">
            <thead className="bg-surface-muted/60 text-foreground-muted font-mono uppercase text-[10px] tracking-wider border-b border-surface-border">
              <tr>
                <th scope="col" className="py-3 px-4">
                  Produto
                </th>
                <th scope="col" className="py-3 px-4">
                  Categorias
                </th>
                <th scope="col" className="py-3 px-4">
                  Variações
                </th>
                <th scope="col" className="py-3 px-4">
                  Faixa de Preço
                </th>
                <th scope="col" className="py-3 px-4">
                  Estoque
                </th>
                <th scope="col" className="py-3 px-4">
                  Situação
                </th>
                <th scope="col" className="py-3 px-4 text-right">
                  Ações
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-surface-border">
              {products.map((p) => {
                const statusBadge =
                  p.status === "published"
                    ? { status: "active" as const, label: "Publicado" }
                    : p.status === "archived"
                      ? { status: "expired" as const, label: "Arquivado" }
                      : { status: "pending" as const, label: "Rascunho" };

                return (
                  <tr key={p.id} className="hover:bg-surface-muted/40 transition-colors">
                    <td data-label="Produto" className="py-3.5 px-4">
                      <div className="flex items-center gap-3">
                        {p.primaryImage ? (
                          /* eslint-disable-next-line @next/next/no-img-element */
                          <img
                            src={p.primaryImage.publicUrl}
                            alt={p.primaryImage.altText || p.name}
                            className="w-11 h-11 rounded-xl object-cover bg-surface-muted shrink-0 border border-surface-border"
                          />
                        ) : (
                          <div className="w-11 h-11 rounded-xl bg-surface-muted flex items-center justify-center shrink-0 border border-surface-border text-foreground-muted">
                            <Package className="w-5 h-5 opacity-40" aria-hidden="true" />
                          </div>
                        )}
                        <div className="min-w-0">
                          <Link
                            href={`/dashboard/retail/produtos/${p.id}`}
                            prefetch={false}
                            className="font-semibold text-foreground hover:text-accent transition-colors text-sm block truncate"
                          >
                            {p.name}
                          </Link>
                          <span className="block font-mono text-[11px] text-foreground-muted truncate">
                            /{p.slug}
                          </span>
                        </div>
                      </div>
                    </td>

                    <td data-label="Categorias" className="py-3.5 px-4">
                      <div className="flex flex-wrap gap-1 max-w-[180px] justify-end sm:justify-start">
                        {p.categories.length > 0 ? (
                          p.categories.map((c) => (
                            <span
                              key={c.id}
                              className="px-2 py-0.5 rounded-full text-[10px] bg-surface-muted border border-surface-border text-foreground-muted font-medium"
                            >
                              {c.name}
                            </span>
                          ))
                        ) : (
                          <span className="text-foreground-muted italic text-[11px]">—</span>
                        )}
                      </div>
                    </td>

                    <td
                      data-label="Variações"
                      className="py-3.5 px-4 font-mono text-foreground tabular-nums"
                    >
                      {p.variants.length}{" "}
                      {p.variants.length === 1 ? "variação" : "variações"}
                    </td>

                    <td
                      data-label="Faixa de Preço"
                      className="py-3.5 px-4 font-mono font-medium text-foreground tabular-nums"
                    >
                      {p.minPriceCents === p.maxPriceCents
                        ? ProductInvariants.formatCentsToCurrency(p.minPriceCents, currency)
                        : `${ProductInvariants.formatCentsToCurrency(
                            p.minPriceCents,
                            currency
                          )} – ${ProductInvariants.formatCentsToCurrency(
                            p.maxPriceCents,
                            currency
                          )}`}
                    </td>

                    <td data-label="Estoque" className="py-3.5 px-4 font-mono tabular-nums">
                      <span
                        className={`font-semibold ${
                          p.totalStock === 0
                            ? "text-amber-600 dark:text-amber-400"
                            : "text-foreground"
                        }`}
                      >
                        {p.totalStock} un
                      </span>
                    </td>

                    <td data-label="Situação" className="py-3.5 px-4">
                      <StatusBadge status={statusBadge.status} label={statusBadge.label} />
                    </td>

                    <td data-label="Ações" className="py-3.5 px-4 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <Link
                          href={`/dashboard/retail/produtos/${p.id}`}
                          prefetch={false}
                          className="inline-flex items-center gap-1 text-xs font-semibold px-3 py-1.5 rounded-xl bg-surface-muted hover:bg-accent/10 hover:text-accent border border-surface-border transition-colors text-foreground"
                        >
                          <Edit className="w-3 h-3 text-foreground-muted" aria-hidden="true" />
                          <span>Editar</span>
                        </Link>

                        {canWrite && p.status !== "published" && (
                          <button
                            type="button"
                            onClick={() => handlePublish(p.id)}
                            disabled={loadingAction === p.id}
                            className="px-2.5 py-1.5 text-xs font-semibold rounded-xl text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/10 transition-colors cursor-pointer disabled:opacity-50"
                          >
                            Publicar
                          </button>
                        )}

                        {canWrite && p.status === "published" && (
                          <button
                            type="button"
                            onClick={() => handleArchive(p.id)}
                            disabled={loadingAction === p.id}
                            className="px-2.5 py-1.5 text-xs font-medium rounded-xl text-foreground-muted hover:text-foreground hover:bg-surface-muted transition-colors cursor-pointer disabled:opacity-50"
                          >
                            Arquivar
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </DataTable>
        )}

        {/* Paginação */}
        {totalPages > 1 && (
          <div className="p-4 border-t border-surface-border flex items-center justify-between text-xs text-foreground-muted">
            <span>
              Mostrando {products.length} de {totalCount} produtos
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => updateFilters({ page: String(page - 1) })}
                disabled={page <= 1}
                className="px-3 py-1.5 rounded-xl bg-surface-muted border border-surface-border disabled:opacity-40 hover:bg-surface cursor-pointer"
              >
                Anterior
              </button>
              <span className="font-mono tabular-nums">
                {page} / {totalPages}
              </span>
              <button
                type="button"
                onClick={() => updateFilters({ page: String(page + 1) })}
                disabled={page >= totalPages}
                className="px-3 py-1.5 rounded-xl bg-surface-muted border border-surface-border disabled:opacity-40 hover:bg-surface cursor-pointer"
              >
                Próxima
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

