"use client";

import * as React from "react";
import {
  formatCentsToBrlInput,
  parseBrlCurrencyInput,
} from "@/lib/currency/brl-currency";

export interface CurrencyInputChange {
  cents: number | null;
  raw: string;
  error: string | null;
}

export interface CurrencyInputProps
  extends Omit<
    React.InputHTMLAttributes<HTMLInputElement>,
    "type" | "value" | "defaultValue" | "onChange" | "inputMode"
  > {
  valueCents: number | null;
  onValueChange: (change: CurrencyInputChange) => void;
  allowEmpty?: boolean;
  allowZero?: boolean;
  maxCents?: number;
}

/**
 * Input monetário pt-BR com separação estrita entre texto em edição, formatação no onBlur e saída em centavos inteiros.
 * Não reformata nem altera a posição do cursor durante a digitação ativa.
 */
export function CurrencyInput({
  valueCents,
  onValueChange,
  allowEmpty = false,
  allowZero = true,
  maxCents,
  className = "",
  onFocus,
  onBlur,
  ...rest
}: CurrencyInputProps) {
  const [rawText, setRawText] = React.useState<string>(() =>
    formatCentsToBrlInput(valueCents)
  );
  const isFocusedRef = React.useRef(false);
  const isComposingRef = React.useRef(false);
  const lastEmittedCentsRef = React.useRef<number | null>(valueCents ?? null);

  React.useEffect(() => {
    const normalizedProp = valueCents ?? null;
    if (!isFocusedRef.current && normalizedProp !== lastEmittedCentsRef.current) {
      setRawText(formatCentsToBrlInput(normalizedProp));
      lastEmittedCentsRef.current = normalizedProp;
    }
  }, [valueCents]);

  const evaluateAndEmit = (nextRaw: string, shouldFormatOnValid: boolean) => {
    const parsed = parseBrlCurrencyInput(nextRaw, {
      allowEmpty,
      allowZero,
      maxCents,
    });

    if (parsed.ok) {
      lastEmittedCentsRef.current = parsed.cents;
      const outputText = shouldFormatOnValid
        ? formatCentsToBrlInput(parsed.cents)
        : nextRaw;
      if (shouldFormatOnValid) {
        setRawText(outputText);
      }
      onValueChange({
        cents: parsed.cents,
        raw: outputText,
        error: null,
      });
    } else {
      onValueChange({
        cents: null,
        raw: nextRaw,
        error: parsed.message,
      });
    }
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const nextRaw = e.target.value;
    setRawText(nextRaw);
    if (!isComposingRef.current) {
      evaluateAndEmit(nextRaw, false);
    }
  };

  const handleCompositionStart = () => {
    isComposingRef.current = true;
  };

  const handleCompositionEnd = (e: React.CompositionEvent<HTMLInputElement>) => {
    isComposingRef.current = false;
    const nextRaw = e.currentTarget.value;
    setRawText(nextRaw);
    evaluateAndEmit(nextRaw, false);
  };

  const handleFocus = (e: React.FocusEvent<HTMLInputElement>) => {
    isFocusedRef.current = true;
    onFocus?.(e);
  };

  const handleBlur = (e: React.FocusEvent<HTMLInputElement>) => {
    isFocusedRef.current = false;
    evaluateAndEmit(e.currentTarget.value, true);
    onBlur?.(e);
  };

  return (
    <input
      {...rest}
      type="text"
      inputMode="decimal"
      autoComplete="off"
      autoCorrect="off"
      autoCapitalize="none"
      spellCheck={false}
      value={rawText}
      onChange={handleChange}
      onCompositionStart={handleCompositionStart}
      onCompositionEnd={handleCompositionEnd}
      onFocus={handleFocus}
      onBlur={handleBlur}
      className={className}
    />
  );
}
