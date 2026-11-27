"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Tag, Plus, Edit, Trash2, X } from "lucide-react";
import type { RetailCategory } from "../types";
import {
  createCategoryAction,
  updateCategoryAction,
  deleteCategoryAction,
} from "../actions/retail-category.actions";
import { ProductInvariants } from "../domain/product-invariants";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { DataTable } from "@/components/ui/data-table";
import { StatusBadge } from "@/components/ui/status-badge";
import { EmptyState } from "@/components/ui/empty-state";
import { AlertBanner } from "@/components/ui/alert-banner";
import { ConfirmationDialog } from "@/components/ui/confirmation-dialog";

interface RetailCategoryManagerProps {
  tenantId: string;
  categories: RetailCategory[];
  userRole: string;
}

export function RetailCategoryManager({
  tenantId,
  categories,
  userRole,
}: RetailCategoryManagerProps) {
  const router = useRouter();
  const canWrite = userRole === "owner" || userRole === "manager" || userRole === "platform_admin";

  const [isModalOpen, setIsModalOpen] = React.useState(false);
  const [editingCategory, setEditingCategory] = React.useState<RetailCategory | null>(null);
  const [pendingDelete, setPendingDelete] = React.useState<RetailCategory | null>(null);

  const [name, setName] = React.useState("");
  const [slug, setSlug] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [sortOrder, setSortOrder] = React.useState(0);
  const [isActive, setIsActive] = React.useState(true);

  const [loading, setLoading] = React.useState(false);
  const [feedback, setFeedback] = React.useState<{ text: string; error?: boolean } | null>(null);

  const dialogRef = React.useRef<HTMLDialogElement>(null);
  const pressedOutsideRef = React.useRef(false);
  const modalTitleId = React.useId();

  React.useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (isModalOpen && !dialog.open) {
      dialog.showModal();
    } else if (!isModalOpen && dialog.open) {
      dialog.close();
      dialog.returnValue = "";
    }
  }, [isModalOpen]);

  const isPointerOutsideModal = (e: React.PointerEvent<HTMLDialogElement>) => {
    const dialog = dialogRef.current;
    if (!dialog) return false;
    const rect = dialog.getBoundingClientRect();
    return (
      e.clientX < rect.left ||
      e.clientX > rect.right ||
      e.clientY < rect.top ||
      e.clientY > rect.bottom
    );
  };

  const openCreateModal = () => {
    setEditingCategory(null);
    setName("");
    setSlug("");
    setDescription("");
    setSortOrder(categories.length);
    setIsActive(true);
    setFeedback(null);
    setIsModalOpen(true);
  };

  const openEditModal = (cat: RetailCategory) => {
    setEditingCategory(cat);
    setName(cat.name);
    setSlug(cat.slug);
    setDescription(cat.description || "");
    setSortOrder(cat.sortOrder);
    setIsActive(cat.isActive);
    setFeedback(null);
    setIsModalOpen(true);
  };

  const handleNameChange = (val: string) => {
    setName(val);
    if (!editingCategory) {
      setSlug(ProductInvariants.slugify(val));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setFeedback(null);

    const formData = new FormData();
    formData.append("name", name);
    formData.append("slug", slug || ProductInvariants.slugify(name));
    formData.append("description", description);
    formData.append("sortOrder", String(sortOrder));
    formData.append("isActive", String(isActive));

    let res;
    if (editingCategory) {
      res = await updateCategoryAction(tenantId, editingCategory.id, null, formData);
    } else {
      res = await createCategoryAction(tenantId, null, formData);
    }

    setLoading(false);

    if (!res.success) {
      setFeedback({ text: res.error || "Não foi possível salvar a categoria.", error: true });
    } else {
      setFeedback({
        text: editingCategory
          ? "Categoria atualizada com sucesso."
          : "Categoria criada com sucesso.",
      });
      setIsModalOpen(false);
      router.refresh();
    }
  };

  const executeDelete = async () => {
    if (!pendingDelete) return;
    const cat = pendingDelete;
    setLoading(true);
    const res = await deleteCategoryAction(tenantId, cat.id);
    setLoading(false);
    setPendingDelete(null);

    if (!res.success) {
      setFeedback({ text: res.error || "Não foi possível excluir a categoria.", error: true });
    } else {
      setFeedback({ text: `Categoria "${cat.name}" excluída com sucesso.` });
      router.refresh();
    }
  };

  return (
    <div className="space-y-6">
      {/* Cabeçalho */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-surface p-5 sm:p-6 rounded-2xl border border-surface-border shadow-[var(--shadow-card)]">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold font-display text-foreground tracking-tight">
            Categorias do Catálogo
          </h1>
          <p className="text-xs sm:text-sm text-foreground-muted mt-0.5">
            Estruture seções, departamentos e coleções para organizar seus produtos
          </p>
        </div>

        {canWrite && (
          <Button type="button" onClick={openCreateModal} size="md">
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>Nova categoria</span>
          </Button>
        )}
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

      {/* Tabela de Categorias */}
      <div className="rounded-2xl bg-surface border border-surface-border overflow-hidden shadow-[var(--shadow-card)]">
        {categories.length === 0 ? (
          <EmptyState
            embedded
            icon={<Tag className="w-5 h-5" aria-hidden="true" />}
            title="Nenhuma categoria cadastrada"
            description="Crie categorias para organizar produtos por coleção, departamento ou linha comercial."
            action={
              canWrite ? (
                <Button type="button" onClick={openCreateModal} size="sm">
                  <Plus className="w-4 h-4" aria-hidden="true" />
                  <span>Nova categoria</span>
                </Button>
              ) : undefined
            }
          />
        ) : (
          <DataTable embedded ariaLabel="Categorias do catálogo">
            <thead className="bg-surface-muted/60 text-foreground-muted font-mono uppercase text-[10px] tracking-wider border-b border-surface-border">
              <tr>
                <th scope="col" className="py-3 px-4 w-16">
                  Ordem
                </th>
                <th scope="col" className="py-3 px-4">
                  Nome da Categoria
                </th>
                <th scope="col" className="py-3 px-4">
                  Endereço
                </th>
                <th scope="col" className="py-3 px-4">
                  Produtos Vinculados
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
              {categories.map((c) => (
                <tr key={c.id} className="hover:bg-surface-muted/40 transition-colors">
                  <td
                    data-label="Ordem"
                    className="py-3.5 px-4 font-mono font-medium text-foreground-muted tabular-nums"
                  >
                    #{c.sortOrder}
                  </td>

                  <td data-label="Nome da Categoria" className="py-3.5 px-4">
                    <div>
                      <span className="font-semibold text-foreground text-sm">{c.name}</span>
                      {c.description && (
                        <p className="text-[11px] text-foreground-muted line-clamp-1">
                          {c.description}
                        </p>
                      )}
                    </div>
                  </td>

                  <td data-label="Endereço" className="py-3.5 px-4 font-mono text-foreground-muted">
                    /{c.slug}
                  </td>

                  <td data-label="Produtos Vinculados" className="py-3.5 px-4 font-mono tabular-nums">
                    <span className="px-2.5 py-0.5 rounded-full bg-surface-muted border border-surface-border text-[11px] font-semibold text-foreground">
                      {c.productCount || 0}{" "}
                      {(c.productCount || 0) === 1 ? "produto" : "produtos"}
                    </span>
                  </td>

                  <td data-label="Situação" className="py-3.5 px-4">
                    <StatusBadge
                      status={c.isActive ? "active" : "expired"}
                      label={c.isActive ? "Ativa" : "Inativa"}
                    />
                  </td>

                  <td data-label="Ações" className="py-3.5 px-4 text-right">
                    {canWrite && (
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEditModal(c)}
                          aria-label={`Editar categoria ${c.name}`}
                          className="inline-flex items-center justify-center min-w-[36px] min-h-[36px] p-1.5 rounded-xl text-foreground-muted hover:text-foreground hover:bg-surface-muted transition-colors cursor-pointer"
                        >
                          <Edit className="w-4 h-4" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setPendingDelete(c)}
                          aria-label={`Excluir categoria ${c.name}`}
                          className="inline-flex items-center justify-center min-w-[36px] min-h-[36px] p-1.5 rounded-xl text-foreground-muted hover:text-red-600 dark:hover:text-red-400 hover:bg-red-500/10 transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" aria-hidden="true" />
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </DataTable>
        )}
      </div>

      {/* Modal Nativo <dialog> para Cadastro / Edição */}
      <dialog
        ref={dialogRef}
        aria-labelledby={modalTitleId}
        {...({ closedby: loading ? "none" : "any" } as Record<string, string>)}
        onCancel={(e) => {
          if (loading) e.preventDefault();
        }}
        onClose={() => {
          if (dialogRef.current) {
            dialogRef.current.returnValue = "";
          }
          setIsModalOpen(false);
        }}
        onPointerDown={(e) => {
          if (!loading && !("closedBy" in HTMLDialogElement.prototype)) {
            pressedOutsideRef.current = isPointerOutsideModal(e);
          }
        }}
        onPointerUp={(e) => {
          if (
            !loading &&
            !("closedBy" in HTMLDialogElement.prototype) &&
            pressedOutsideRef.current &&
            isPointerOutsideModal(e)
          ) {
            setIsModalOpen(false);
          }
          pressedOutsideRef.current = false;
        }}
        className="m-auto w-[min(92vw,28rem)] rounded-2xl bg-surface-elevated text-foreground border border-surface-border p-6 shadow-elevated backdrop:bg-black/60"
      >
        <div className="flex items-center justify-between border-b border-surface-border pb-3 mb-4">
          <h2 id={modalTitleId} className="text-base font-bold font-display text-foreground">
            {editingCategory ? "Editar Categoria" : "Nova Categoria"}
          </h2>
          <button
            type="button"
            onClick={() => setIsModalOpen(false)}
            disabled={loading}
            aria-label="Fechar modal"
            className="inline-flex items-center justify-center w-9 h-9 rounded-xl text-foreground-muted hover:text-foreground hover:bg-surface-muted transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <Label htmlFor="cat-modal-name" required>
              Nome da Categoria
            </Label>
            <Input
              id="cat-modal-name"
              type="text"
              required
              autoFocus
              value={name}
              onChange={(e) => handleNameChange(e.target.value)}
              placeholder="Ex.: Moda Masculina"
            />
          </div>

          <div>
            <Label htmlFor="cat-modal-slug">Endereço na vitrine</Label>
            <Input
              id="cat-modal-slug"
              type="text"
              value={slug}
              onChange={(e) => setSlug(ProductInvariants.slugify(e.target.value))}
              placeholder="moda-masculina"
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              className="font-mono"
            />
          </div>

          <div>
            <Label htmlFor="cat-modal-desc">Descrição</Label>
            <Textarea
              id="cat-modal-desc"
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Descrição breve da coleção ou linha..."
            />
          </div>

          <div className="grid grid-cols-2 gap-3 items-end">
            <div>
              <Label htmlFor="cat-modal-order">Ordem de exibição</Label>
              <Input
                id="cat-modal-order"
                type="number"
                min="0"
                value={sortOrder}
                onChange={(e) => setSortOrder(Number(e.target.value))}
              />
            </div>

            <div className="flex items-center min-h-[44px]">
              <label className="inline-flex items-center gap-2 cursor-pointer text-xs">
                <input
                  type="checkbox"
                  checked={isActive}
                  onChange={(e) => setIsActive(e.target.checked)}
                  className="rounded border-surface-border accent-accent"
                />
                <span className="font-medium text-foreground">Categoria ativa</span>
              </label>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-surface-border">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setIsModalOpen(false)}
              disabled={loading}
            >
              Cancelar
            </Button>
            <Button type="submit" size="sm" isLoading={loading} disabled={loading}>
              {editingCategory ? "Salvar alterações" : "Criar categoria"}
            </Button>
          </div>
        </form>
      </dialog>

      <ConfirmationDialog
        open={Boolean(pendingDelete)}
        onClose={() => setPendingDelete(null)}
        onConfirm={executeDelete}
        isLoading={loading}
        variant="danger"
        title="Excluir categoria"
        description={`Tem certeza de que deseja excluir a categoria "${pendingDelete?.name ?? ""}"? Os produtos vinculados permanecerão no catálogo sem esta marcação.`}
        confirmLabel="Confirmar exclusão"
      />
    </div>
  );
}

