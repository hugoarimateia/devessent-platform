"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  Package,
  Image as ImageIcon,
  CheckCircle2,
  Trash2,
  Upload,
  Star,
  ArrowLeft,
  Save,
  Tag,
  Boxes,
} from "lucide-react";
import type {
  RetailCategory,
  RetailProductWithDetails,
  RetailProductStatus,
} from "../types";
import { ProductInvariants } from "../domain/product-invariants";
import { VariantInvariants } from "../domain/variant-invariants";
import {
  createProductAction,
  updateProductAction,
  deleteProductAction,
} from "../actions/retail-product.actions";
import {
  uploadProductImageAction,
  deleteProductImageAction,
  setPrimaryImageAction,
} from "../actions/retail-image.actions";
import { Button } from "@/components/ui/button";
import {
  CurrencyInput,
  type CurrencyInputChange,
} from "@/components/ui/currency-input";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { AlertBanner } from "@/components/ui/alert-banner";
import { ConfirmationDialog } from "@/components/ui/confirmation-dialog";

interface RetailProductFormProps {
  tenantId: string;
  currency?: string;
  categories: RetailCategory[];
  initialProduct?: RetailProductWithDetails | null;
  userRole: string;
}

export function RetailProductForm({
  tenantId,
  currency: _currency = "BRL",
  categories,
  initialProduct,
  userRole,
}: RetailProductFormProps) {
  const router = useRouter();
  const isEdit = Boolean(initialProduct);

  const canWrite = userRole === "owner" || userRole === "manager" || userRole === "platform_admin";

  // 1. Informações Básicas
  const [name, setName] = React.useState(initialProduct?.name || "");
  const [slug, setSlug] = React.useState(initialProduct?.slug || "");
  const [description, setDescription] = React.useState(initialProduct?.description || "");

  // 2. Categorias
  const [selectedCategoryIds, setSelectedCategoryIds] = React.useState<string[]>(
    initialProduct?.categories.map((c) => c.id) || []
  );

  // 3. Status de Publicação
  const [status, setStatus] = React.useState<RetailProductStatus>(
    initialProduct?.status || "draft"
  );

  // 4. Opções e Variantes
  const [options, setOptions] = React.useState<Array<{ name: string; values: string[] }>>(
    initialProduct?.options.map((o) => ({ name: o.name, values: o.values })) || []
  );

  const [newOptionName, setNewOptionName] = React.useState("");
  const [newOptionValue, setNewOptionValue] = React.useState("");

  const variantSeqRef = React.useRef(initialProduct?.variants.length || 1);

  const [variants, setVariants] = React.useState<
    Array<{
      _localKey: string;
      id?: string;
      sku: string;
      name: string;
      priceCents: number;
      compareAtPriceCents: number | null;
      stockQuantity: number;
      isAvailable: boolean;
      optionsSummary: Record<string, string>;
    }>
  >(
    initialProduct?.variants.map((v, idx) => ({
      _localKey: v.id || `var-init-${idx}`,
      id: v.id,
      sku: v.sku,
      name: v.name,
      priceCents: v.priceCents,
      compareAtPriceCents: v.compareAtPriceCents,
      stockQuantity: v.stockQuantity,
      isAvailable: v.isAvailable,
      optionsSummary: v.optionsSummary,
    })) || [
      {
        _localKey: "var-default-0",
        sku: "PROD-001",
        name: "Padrão",
        priceCents: 9900,
        compareAtPriceCents: null,
        stockQuantity: 10,
        isAvailable: true,
        optionsSummary: {},
      },
    ]
  );

  const [variantPriceErrors, setVariantPriceErrors] = React.useState<
    Record<string, { price?: string; compareAt?: string }>
  >({});

  // 5. Estado de UI / Feedback
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [success, setSuccess] = React.useState<string | null>(null);
  const [uploadingImage, setUploadingImage] = React.useState(false);
  const [pendingDeleteOpen, setPendingDeleteOpen] = React.useState(false);

  // Auto-slug se for novo produto
  const handleNameChange = (val: string) => {
    setName(val);
    if (!isEdit && (!slug || slug === ProductInvariants.slugify(name))) {
      setSlug(ProductInvariants.slugify(val));
    }
  };

  // Toggle Categoria
  const toggleCategory = (catId: string) => {
    setSelectedCategoryIds((prev) =>
      prev.includes(catId) ? prev.filter((id) => id !== catId) : [...prev, catId]
    );
  };

  // Adicionar Opção
  const handleAddOption = () => {
    if (!newOptionName.trim()) return;
    const values = newOptionValue
      .split(",")
      .map((v) => v.trim())
      .filter(Boolean);
    if (values.length === 0) return;

    const nextOptions = [...options, { name: newOptionName.trim(), values }];
    setOptions(nextOptions);
    setNewOptionName("");
    setNewOptionValue("");

    // Recalcular variantes combinadas
    const combos = VariantInvariants.generateCombinations(nextOptions);
    if (combos.length > 0) {
      const nextVariants = combos.map((combo, idx) => {
        const comboName = Object.values(combo).join(" / ");
        const baseSku = (slug || "SKU").toUpperCase().replace(/[^A-Z0-9]/g, "");
        const skuSuffix = Object.values(combo)
          .join("-")
          .toUpperCase()
          .replace(/[^A-Z0-9-]/g, "");
        return {
          _localKey: `var-combo-${++variantSeqRef.current}`,
          sku: `${baseSku}-${skuSuffix || idx + 1}`,
          name: comboName,
          priceCents: variants[0]?.priceCents ?? 9900,
          compareAtPriceCents: variants[0]?.compareAtPriceCents ?? null,
          stockQuantity: 10,
          isAvailable: true,
          optionsSummary: combo,
        };
      });
      setVariants(nextVariants);
      setVariantPriceErrors({});
    }
  };

  // Remover Opção
  const handleRemoveOption = (index: number) => {
    const next = options.filter((_, i) => i !== index);
    setOptions(next);
  };

  // Atualizar Variante específica
  const handleVariantChange = (
    index: number,
    field: string,
    value: string | number | boolean | null
  ) => {
    setVariants((prev) => {
      const next = [...prev];
      next[index] = {
        ...next[index],
        [field]: value,
      };
      return next;
    });
  };

  // Atualizar campo monetário da variante com preservação do texto digitado e validação explícita
  const handleVariantCurrencyChange = (
    localKey: string,
    index: number,
    field: "priceCents" | "compareAtPriceCents",
    result: CurrencyInputChange
  ) => {
    const errorKey = field === "priceCents" ? "price" : "compareAt";
    setVariantPriceErrors((prev) => {
      const current = prev[localKey] || {};
      const nextEntry = { ...current, [errorKey]: result.error || undefined };
      if (!nextEntry.price && !nextEntry.compareAt) {
        const copy = { ...prev };
        delete copy[localKey];
        return copy;
      }
      return { ...prev, [localKey]: nextEntry };
    });

    if (result.error === null) {
      const resolvedValue = field === "priceCents" ? (result.cents ?? 0) : result.cents;
      setVariants((prev) => {
        const next = [...prev];
        if (!next[index]) return prev;
        next[index] = {
          ...next[index],
          [field]: resolvedValue,
        };
        return next;
      });
    }
  };

  // Checklist de Publicação
  const publicationCheck = React.useMemo(() => {
    return ProductInvariants.checkPublicationReadiness({
      name,
      variants,
      images: initialProduct?.images,
    });
  }, [name, variants, initialProduct]);

  // Submissão do Formulário
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    setLoading(true);

    const hasInlineCurrencyError = variants.some((v) => {
      const errs = variantPriceErrors[v._localKey];
      return Boolean(errs?.price || errs?.compareAt);
    });

    if (hasInlineCurrencyError) {
      setError("Corrija os campos de preço inválidos na tabela de variações antes de salvar.");
      setLoading(false);
      return;
    }

    for (const v of variants) {
      if (
        v.compareAtPriceCents !== null &&
        v.compareAtPriceCents !== undefined &&
        v.compareAtPriceCents < v.priceCents
      ) {
        setError(
          `Na variação "${v.name || v.sku}", o preço comparativo não pode ser menor que o preço de venda.`
        );
        setLoading(false);
        return;
      }
    }

    if (status === "published" && !publicationCheck.canPublish) {
      setError(
        `Não é possível publicar: ${publicationCheck.reasons.join(" ")}`
      );
      setLoading(false);
      return;
    }

    const sanitizedVariants = variants.map(({ _localKey: _ignoredKey, ...rest }, idx) => ({
      ...rest,
      sortOrder: idx,
    }));

    try {
      if (isEdit && initialProduct) {
        const res = await updateProductAction(tenantId, {
          id: initialProduct.id,
          name,
          slug,
          description: description || null,
          status,
          categoryIds: selectedCategoryIds,
          options: options.map((o, idx) => ({ name: o.name, values: o.values, position: idx })),
          variants: sanitizedVariants,
        });

        if (!res.success) {
          setError(res.error || "Falha ao atualizar produto.");
        } else {
          setSuccess("Produto atualizado com sucesso!");
          router.refresh();
        }
      } else {
        const res = await createProductAction(tenantId, {
          name,
          slug,
          description: description || null,
          status,
          categoryIds: selectedCategoryIds,
          options: options.map((o, idx) => ({ name: o.name, values: o.values, position: idx })),
          variants: sanitizedVariants,
        });

        if (!res.success) {
          setError(res.error || "Falha ao criar produto.");
        } else {
          const createdProduct = res.data as { id: string } | undefined;
          if (createdProduct?.id) {
            router.push(`/dashboard/retail/produtos/${createdProduct.id}`);
          } else {
            router.push("/dashboard/retail/produtos");
          }
        }
      }
    } finally {
      setLoading(false);
    }
  };

  // Upload de Imagem
  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!initialProduct || !e.target.files || e.target.files.length === 0) return;
    const file = e.target.files[0];
    const formData = new FormData();
    formData.append("file", file);
    formData.append("altText", name);

    setUploadingImage(true);
    setError(null);

    const res = await uploadProductImageAction(tenantId, initialProduct.id, formData);
    setUploadingImage(false);

    if (!res.success) {
      setError(res.error || "Erro no upload da imagem.");
    } else {
      router.refresh();
    }
  };

  // Excluir Imagem
  const handleDeleteImage = async (imageId: string) => {
    if (!initialProduct) return;
    setError(null);
    const res = await deleteProductImageAction(tenantId, initialProduct.id, imageId);
    if (!res.success) {
      setError(res.error || "Erro ao excluir imagem.");
    } else {
      router.refresh();
    }
  };

  // Definir Imagem Principal
  const handleSetPrimary = async (imageId: string) => {
    if (!initialProduct) return;
    setError(null);
    const res = await setPrimaryImageAction(tenantId, initialProduct.id, imageId);
    if (!res.success) {
      setError(res.error || "Erro ao definir imagem principal.");
    } else {
      router.refresh();
    }
  };

  // Excluir Produto
  const executeDeleteProduct = async () => {
    if (!initialProduct) return;
    setLoading(true);
    const res = await deleteProductAction(tenantId, initialProduct.id);
    setPendingDeleteOpen(false);
    if (!res.success) {
      setError(res.error || "Não foi possível excluir o produto.");
      setLoading(false);
    } else {
      router.push("/dashboard/retail/produtos");
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-8 max-w-4xl mx-auto pb-12">
      {/* Barra de Topo com Ações */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-surface-border pb-5">
        <div className="flex items-center gap-3">
          <Link
            href="/dashboard/retail/produtos"
            aria-label="Voltar ao catálogo"
            className="w-10 h-10 rounded-xl bg-surface border border-surface-border flex items-center justify-center text-foreground-muted hover:text-foreground hover:bg-surface-muted transition-colors shrink-0"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          </Link>
          <div>
            <h1 className="text-xl sm:text-2xl font-bold font-display text-foreground tracking-tight">
              {isEdit ? "Editar Produto" : "Novo Produto"}
            </h1>
            <p className="text-xs sm:text-sm text-foreground-muted">
              {isEdit && initialProduct
                ? "Atualize informações, imagens, variações e estoque deste produto"
                : "Preencha as informações para publicar no catálogo da sua loja"}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          {isEdit && canWrite && (
            <Button
              type="button"
              variant="outline"
              size="md"
              onClick={() => setPendingDeleteOpen(true)}
              disabled={loading}
              className="border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-300 hover:bg-red-500/20"
            >
              Excluir
            </Button>
          )}

          {canWrite && (
            <Button type="submit" size="md" isLoading={loading} disabled={loading}>
              <Save className="w-4 h-4" aria-hidden="true" />
              <span>{loading ? "Salvando..." : isEdit ? "Salvar alterações" : "Criar produto"}</span>
            </Button>
          )}
        </div>
      </div>

      {error && (
        <AlertBanner variant="error" title="Não foi possível concluir" onDismiss={() => setError(null)}>
          {error}
        </AlertBanner>
      )}

      {success && (
        <AlertBanner variant="success" title="Alteração registrada" onDismiss={() => setSuccess(null)}>
          {success}
        </AlertBanner>
      )}

      {/* SEÇÃO 1: Informações Básicas */}
      <section className="bg-surface p-6 rounded-2xl border border-surface-border space-y-4 shadow-[var(--shadow-card)]">
        <div className="flex items-center gap-2 border-b border-surface-border pb-3">
          <Package className="w-4 h-4 text-accent" aria-hidden="true" />
          <h2 className="text-base font-semibold font-display text-foreground">
            1. Informações Básicas
          </h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <Label htmlFor="product-name" required>
              Nome do Produto
            </Label>
            <Input
              id="product-name"
              type="text"
              required
              value={name}
              onChange={(e) => handleNameChange(e.target.value)}
              placeholder="Ex.: Camiseta Essential Linho"
            />
          </div>

          <div>
            <Label htmlFor="product-slug" required>
              Endereço na vitrine
            </Label>
            <Input
              id="product-slug"
              type="text"
              required
              value={slug}
              onChange={(e) => setSlug(ProductInvariants.slugify(e.target.value))}
              placeholder="camiseta-essential-linho"
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              className="font-mono"
            />
          </div>
        </div>

        <div>
          <Label htmlFor="product-description">Descrição do Produto</Label>
          <Textarea
            id="product-description"
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Descreva detalhes, composição, especificações ou características do item..."
          />
        </div>
      </section>

      {/* SEÇÃO 2: Categorias */}
      <section className="bg-surface p-6 rounded-2xl border border-surface-border space-y-4 shadow-[var(--shadow-card)]">
        <div className="flex items-center justify-between border-b border-surface-border pb-3">
          <div className="flex items-center gap-2">
            <Tag className="w-4 h-4 text-accent" aria-hidden="true" />
            <h2 className="text-base font-semibold font-display text-foreground">
              2. Categorias do Produto
            </h2>
          </div>
          <Link
            href="/dashboard/retail/categorias"
            className="text-xs font-semibold text-accent hover:underline"
          >
            Gerenciar categorias
          </Link>
        </div>

        {categories.length === 0 ? (
          <p className="text-xs text-foreground-muted">
            Nenhuma categoria cadastrada ainda. Crie categorias na aba lateral para organizar seu catálogo.
          </p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {categories.map((c) => {
              const isSelected = selectedCategoryIds.includes(c.id);
              return (
                <button
                  type="button"
                  key={c.id}
                  aria-pressed={isSelected}
                  onClick={() => toggleCategory(c.id)}
                  className={`px-3.5 py-1.5 rounded-full text-xs font-medium border transition-colors cursor-pointer ${isSelected
                    ? "bg-accent text-accent-foreground border-accent font-semibold"
                    : "bg-surface-muted text-foreground-muted border-surface-border hover:text-foreground"
                    }`}
                >
                  {c.name}
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* SEÇÃO 3: Imagens e Mídia */}
      <section className="bg-surface p-6 rounded-2xl border border-surface-border space-y-4 shadow-[var(--shadow-card)]">
        <div className="flex items-center justify-between border-b border-surface-border pb-3">
          <div className="flex items-center gap-2">
            <ImageIcon className="w-4 h-4 text-accent" aria-hidden="true" />
            <h2 className="text-base font-semibold font-display text-foreground">
              3. Imagens do Produto
            </h2>
          </div>
          {isEdit && (
            <label className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-surface-muted border border-surface-border text-xs font-semibold text-foreground hover:bg-surface cursor-pointer focus-within:ring-2 focus-within:ring-accent/50">
              <Upload className="w-3.5 h-3.5 text-accent" aria-hidden="true" />
              <span>{uploadingImage ? "Enviando..." : "Adicionar imagem"}</span>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif"
                onChange={handleImageUpload}
                disabled={uploadingImage}
                className="sr-only"
              />
            </label>
          )}
        </div>

        {!isEdit ? (
          <p className="text-xs text-foreground-muted">
            O envio de imagens da galeria ficará disponível logo após salvar o produto.
          </p>
        ) : initialProduct?.images.length === 0 ? (
          <div className="p-8 border border-dashed border-surface-border rounded-xl text-center text-foreground-muted">
            <ImageIcon className="w-8 h-8 mx-auto mb-2 opacity-30" aria-hidden="true" />
            <p className="text-xs font-medium text-foreground">Nenhuma imagem enviada para este produto.</p>
            <p className="text-[11px] mt-0.5">Formatos aceitos: JPG, PNG, WebP e GIF (máx. 5 MB).</p>
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            {initialProduct?.images.map((img) => (
              <div
                key={img.id}
                className={`relative group rounded-xl overflow-hidden border bg-surface-muted flex flex-col ${img.isPrimary ? "ring-2 ring-accent border-transparent" : "border-surface-border"
                  }`}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={img.publicUrl}
                  alt={img.altText || name}
                  className="w-full h-36 object-cover"
                />
                <div className="p-2 bg-surface flex items-center justify-between border-t border-surface-border">
                  {img.isPrimary ? (
                    <span className="text-[10px] font-semibold text-emerald-700 dark:text-emerald-300 flex items-center gap-1">
                      <Star className="w-3 h-3 fill-current" aria-hidden="true" />
                      Principal
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleSetPrimary(img.id)}
                      className="text-[10px] text-foreground-muted hover:text-foreground font-medium cursor-pointer"
                    >
                      Tornar principal
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => handleDeleteImage(img.id)}
                    aria-label="Excluir imagem do produto"
                    className="text-foreground-muted hover:text-red-600 dark:hover:text-red-400 p-1.5 rounded-lg hover:bg-red-500/10 transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* SEÇÃO 4: Opções e Variantes */}
      <section className="bg-surface p-6 rounded-2xl border border-surface-border space-y-4 shadow-[var(--shadow-card)]">
        <div className="flex items-center gap-2 border-b border-surface-border pb-3">
          <Boxes className="w-4 h-4 text-accent" aria-hidden="true" />
          <h2 className="text-base font-semibold font-display text-foreground">
            4. Atributos, Opções e Variações
          </h2>
        </div>

        {/* Gerador de Opções */}
        <div className="p-4 rounded-xl bg-surface-muted/60 border border-surface-border space-y-3">
          <span className="text-xs font-semibold text-foreground block">
            Adicionar atributo (Ex.: Tamanho, Cor, Material)
          </span>
          <div className="flex flex-col sm:flex-row gap-2">
            <Input
              type="text"
              aria-label="Nome do atributo"
              placeholder="Nome (ex: Tamanho)"
              value={newOptionName}
              onChange={(e) => setNewOptionName(e.target.value)}
              className="sm:w-1/3"
            />
            <Input
              type="text"
              aria-label="Valores do atributo separados por vírgula"
              placeholder="Valores separados por vírgula (ex: P, M, G, GG)"
              value={newOptionValue}
              onChange={(e) => setNewOptionValue(e.target.value)}
              className="flex-1"
            />
            <Button
              type="button"
              variant="outline"
              size="md"
              onClick={handleAddOption}
              className="shrink-0"
            >
              Adicionar opção
            </Button>
          </div>

          {options.length > 0 && (
            <div className="flex flex-wrap gap-2 pt-2 border-t border-surface-border">
              {options.map((opt, idx) => (
                <div
                  key={opt.name}
                  className="px-2.5 py-1 rounded-xl bg-surface border border-surface-border text-xs flex items-center gap-2"
                >
                  <span className="font-semibold text-foreground">{opt.name}:</span>
                  <span className="text-foreground-muted">{opt.values.join(", ")}</span>
                  <button
                    type="button"
                    onClick={() => handleRemoveOption(idx)}
                    aria-label={`Remover atributo ${opt.name}`}
                    className="text-foreground-muted hover:text-red-500 font-bold ml-1 px-1 cursor-pointer"
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Tabela de Variantes */}
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-surface-muted/60 text-foreground-muted font-mono uppercase text-[10px] tracking-wider border-b border-surface-border">
              <tr>
                <th scope="col" className="py-2.5 px-3">
                  SKU *
                </th>
                <th scope="col" className="py-2.5 px-3">
                  Variação / Nome
                </th>
                <th scope="col" className="py-2.5 px-3">
                  Preço Venda (R$) *
                </th>
                <th scope="col" className="py-2.5 px-3">
                  Preço Comparativo (R$)
                </th>
                <th scope="col" className="py-2.5 px-3">
                  Estoque
                </th>
                <th scope="col" className="py-2.5 px-3 text-center">
                  Disponível
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-surface-border">
              {variants.map((v, idx) => {
                const vErrors = variantPriceErrors[v._localKey];
                return (
                  <tr key={v._localKey} className="hover:bg-surface-muted/30 align-top">
                    <td className="py-2.5 px-3">
                      <input
                        type="text"
                        required
                        aria-label={`SKU da variação ${idx + 1}`}
                        value={v.sku}
                        onChange={(e) => handleVariantChange(idx, "sku", e.target.value.toUpperCase())}
                        className="w-28 px-2.5 py-1.5 rounded-lg bg-surface border border-surface-border font-mono text-xs uppercase text-foreground focus:outline-none focus:ring-2 focus:ring-accent/35"
                      />
                    </td>

                    <td className="py-2.5 px-3">
                      <input
                        type="text"
                        required
                        aria-label={`Nome da variação ${idx + 1}`}
                        value={v.name}
                        onChange={(e) => handleVariantChange(idx, "name", e.target.value)}
                        className="w-36 px-2.5 py-1.5 rounded-lg bg-surface border border-surface-border text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-accent/35"
                      />
                    </td>

                    <td className="py-2.5 px-3">
                      <div className="space-y-1">
                        <CurrencyInput
                          valueCents={v.priceCents}
                          allowEmpty={false}
                          allowZero={true}
                          required
                          aria-label={`Preço de venda da variação ${idx + 1}`}
                          aria-invalid={Boolean(vErrors?.price)}
                          aria-describedby={vErrors?.price ? `${v._localKey}-price-error` : undefined}
                          onValueChange={(res) =>
                            handleVariantCurrencyChange(v._localKey, idx, "priceCents", res)
                          }
                          placeholder="0,00"
                          className={`w-28 px-2.5 py-1.5 rounded-lg bg-surface border font-mono text-base sm:text-xs text-foreground tabular-nums focus:outline-none focus:ring-2 ${
                            vErrors?.price
                              ? "border-red-500/70 focus:ring-red-500/35"
                              : "border-surface-border focus:ring-accent/35"
                          }`}
                        />
                        {vErrors?.price && (
                          <p
                            id={`${v._localKey}-price-error`}
                            role="alert"
                            className="text-[11px] leading-tight text-red-600 dark:text-red-400 max-w-[14rem]"
                          >
                            {vErrors.price}
                          </p>
                        )}
                      </div>
                    </td>

                    <td className="py-2.5 px-3">
                      <div className="space-y-1">
                        <CurrencyInput
                          valueCents={v.compareAtPriceCents}
                          allowEmpty={true}
                          allowZero={true}
                          aria-label={`Preço comparativo da variação ${idx + 1}`}
                          aria-invalid={Boolean(vErrors?.compareAt)}
                          aria-describedby={
                            vErrors?.compareAt ? `${v._localKey}-compare-error` : undefined
                          }
                          onValueChange={(res) =>
                            handleVariantCurrencyChange(
                              v._localKey,
                              idx,
                              "compareAtPriceCents",
                              res
                            )
                          }
                          placeholder="—"
                          className={`w-28 px-2.5 py-1.5 rounded-lg bg-surface border font-mono text-base sm:text-xs text-foreground tabular-nums focus:outline-none focus:ring-2 ${
                            vErrors?.compareAt
                              ? "border-red-500/70 focus:ring-red-500/35"
                              : "border-surface-border focus:ring-accent/35"
                          }`}
                        />
                        {vErrors?.compareAt && (
                          <p
                            id={`${v._localKey}-compare-error`}
                            role="alert"
                            className="text-[11px] leading-tight text-red-600 dark:text-red-400 max-w-[14rem]"
                          >
                            {vErrors.compareAt}
                          </p>
                        )}
                      </div>
                    </td>

                    <td className="py-2.5 px-3">
                      <input
                        type="number"
                        min="0"
                        aria-label={`Estoque da variação ${idx + 1}`}
                        value={v.stockQuantity}
                        onChange={(e) =>
                          handleVariantChange(idx, "stockQuantity", Number(e.target.value))
                        }
                        className="w-16 px-2.5 py-1.5 rounded-lg bg-surface border border-surface-border font-mono text-xs text-foreground tabular-nums focus:outline-none focus:ring-2 focus:ring-accent/35"
                      />
                    </td>

                    <td className="py-2.5 px-3 text-center pt-3.5">
                      <input
                        type="checkbox"
                        aria-label={`Disponibilidade da variação ${idx + 1}`}
                        checked={v.isAvailable}
                        onChange={(e) => handleVariantChange(idx, "isAvailable", e.target.checked)}
                        className="rounded border-surface-border accent-accent"
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* SEÇÃO 5: Publicação & Visibilidade */}
      <section className="bg-surface p-6 rounded-2xl border border-surface-border space-y-4 shadow-[var(--shadow-card)]">
        <div className="flex items-center gap-2 border-b border-surface-border pb-3">
          <CheckCircle2 className="w-4 h-4 text-accent" aria-hidden="true" />
          <h2 className="text-base font-semibold font-display text-foreground">
            5. Estado de Publicação no Catálogo
          </h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <label
            className={`p-4 rounded-xl border cursor-pointer flex flex-col justify-between transition-colors ${status === "draft"
              ? "bg-amber-500/10 border-amber-500/40 text-amber-800 dark:text-amber-300"
              : "bg-surface-muted/40 border-surface-border text-foreground-muted"
              }`}
          >
            <div className="flex items-center gap-2 mb-2">
              <input
                type="radio"
                name="status"
                value="draft"
                checked={status === "draft"}
                onChange={() => setStatus("draft")}
                className="accent-accent"
              />
              <span className="font-semibold text-sm text-foreground">Rascunho</span>
            </div>
            <p className="text-xs opacity-85">
              Visível apenas internamente para a equipe da loja.
            </p>
          </label>

          <label
            className={`p-4 rounded-xl border cursor-pointer flex flex-col justify-between transition-colors ${status === "published"
              ? "bg-emerald-500/10 border-emerald-500/40 text-emerald-800 dark:text-emerald-300"
              : "bg-surface-muted/40 border-surface-border text-foreground-muted"
              }`}
          >
            <div className="flex items-center gap-2 mb-2">
              <input
                type="radio"
                name="status"
                value="published"
                checked={status === "published"}
                onChange={() => setStatus("published")}
                className="accent-accent"
              />
              <span className="font-semibold text-sm text-foreground">Publicado</span>
            </div>
            <p className="text-xs opacity-85">
              Disponível para compra e exibição na vitrine da loja.
            </p>
          </label>

          <label
            className={`p-4 rounded-xl border cursor-pointer flex flex-col justify-between transition-colors ${status === "archived"
              ? "bg-surface-muted border-surface-border text-foreground"
              : "bg-surface-muted/40 border-surface-border text-foreground-muted"
              }`}
          >
            <div className="flex items-center gap-2 mb-2">
              <input
                type="radio"
                name="status"
                value="archived"
                checked={status === "archived"}
                onChange={() => setStatus("archived")}
                className="accent-accent"
              />
              <span className="font-semibold text-sm text-foreground">Arquivado</span>
            </div>
            <p className="text-xs opacity-85">
              Ocultado da vitrine sem apagar o histórico comercial.
            </p>
          </label>
        </div>

        {/* Checklist de Validação */}
        <div className="p-4 rounded-xl bg-surface-muted/40 border border-surface-border text-xs space-y-1.5">
          <span className="font-semibold text-foreground block mb-1">
            Critérios para publicação na loja:
          </span>
          <div className="flex items-center gap-2">
            <span
              className={name.trim().length >= 2 ? "text-emerald-600 dark:text-emerald-400" : "text-foreground-muted"}
            >
              {name.trim().length >= 2 ? "✓" : "○"}
            </span>
            <span>Nome válido (mínimo de 2 caracteres)</span>
          </div>
          <div className="flex items-center gap-2">
            <span
              className={variants.length >= 1 ? "text-emerald-600 dark:text-emerald-400" : "text-foreground-muted"}
            >
              {variants.length >= 1 ? "✓" : "○"}
            </span>
            <span>Pelo menos 1 variação cadastrada</span>
          </div>
          <div className="flex items-center gap-2">
            <span
              className={
                variants.every((v) => v.priceCents > 0)
                  ? "text-emerald-600 dark:text-emerald-400"
                  : "text-foreground-muted"
              }
            >
              {variants.every((v) => v.priceCents > 0) ? "✓" : "○"}
            </span>
            <span>Preço de venda maior que zero em todas as variações</span>
          </div>
        </div>
      </section>

      <ConfirmationDialog
        open={pendingDeleteOpen}
        onClose={() => setPendingDeleteOpen(false)}
        onConfirm={executeDeleteProduct}
        isLoading={loading}
        variant="danger"
        title="Excluir produto do catálogo"
        description={`Tem certeza de que deseja excluir "${initialProduct?.name || name || "este produto"}" do catálogo? Esta ação removerá o item da vitrine.`}
        confirmLabel="Confirmar exclusão"
      />
    </form>
  );
}

