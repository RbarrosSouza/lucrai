import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Search, X } from 'lucide-react';
import type { Category, CostCenter } from '../../types';
import { TransactionType } from '../../types';

type Item = {
  id: string;
  label: string;
  /** Caminho hierárquico compacto. Vazio quando seria redundante (igual ao label). */
  breadcrumb: string;
};

function normalize(s: string) {
  return (s ?? '').trim().toLowerCase();
}

function buildItems(params: {
  categories: Category[];
  costCenters: CostCenter[];
  type: TransactionType;
  query: string;
}): Item[] {
  const { categories, costCenters, type, query } = params;

  const activeCategories = categories.filter((c) => c.isActive);
  const byId = new Map<string, Category>();
  for (const c of activeCategories) byId.set(c.id, c);

  // Resolve a raiz subindo pela cadeia de parent_id (proteção contra ciclo).
  const getRoot = (cat: Category): Category => {
    let cur: Category = cat;
    const seen = new Set<string>();
    while (cur.parentId) {
      if (seen.has(cur.id)) break;
      seen.add(cur.id);
      const parent = byId.get(cur.parentId);
      if (!parent) break;
      cur = parent;
    }
    return cur;
  };

  const eligible = costCenters
    .filter((cc) => cc.isActive)
    .map((cc) => ({ cc, cat: byId.get(cc.dreCategoryId) }))
    .filter((x): x is { cc: CostCenter; cat: Category } => !!x.cat && x.cat.type === type);

  // Deduplicação visual: o seed pode duplicar centros (mesmo nome + mesma DRE-pai).
  // Mantemos só o primeiro (sort por id pra estabilidade) — outros UUIDs órfãos
  // continuam no banco e ainda resolvem ao editar transações antigas.
  const seen = new Set<string>();
  const deduped = eligible
    .slice()
    .sort((a, b) => a.cc.id.localeCompare(b.cc.id))
    .filter(({ cc, cat }) => {
      const key = `${cc.name}|${cat.name}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });

  // Lista plana com breadcrumb compacto. Quando os 3 níveis (raiz, subcat, cc)
  // colidem em nome, o breadcrumb fica vazio para evitar redundância visual.
  const items: Item[] = deduped.map(({ cc, cat }) => {
    const root = getRoot(cat);
    const sameAsCc = (n: string) => normalize(n) === normalize(cc.name);
    const parts: string[] = [];
    if (!sameAsCc(root.name)) parts.push(root.name);
    if (cat.id !== root.id && !sameAsCc(cat.name)) parts.push(cat.name);
    return {
      id: cc.id,
      label: cc.name,
      breadcrumb: parts.join(' › '),
    };
  });

  items.sort(
    (a, b) => a.breadcrumb.localeCompare(b.breadcrumb) || a.label.localeCompare(b.label)
  );

  const q = normalize(query);
  if (!q) return items;
  return items.filter((it) => normalize(`${it.label} ${it.breadcrumb}`).includes(q));
}

export function CostCenterSelect({
  categories,
  costCenters,
  type,
  value,
  onChange,
  onOpen,
  placeholder = 'Selecione um centro de custo',
  disabled = false,
  disabledHint,
}: {
  categories: Category[];
  costCenters: CostCenter[];
  type: TransactionType;
  value: string;
  onChange: (id: string) => void;
  onOpen?: () => void;
  placeholder?: string;
  disabled?: boolean;
  disabledHint?: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const rootRef = useRef<HTMLDivElement | null>(null);

  const selected = useMemo(() => costCenters.find((c) => c.id === value), [costCenters, value]);
  const items = useMemo(
    () => buildItems({ categories, costCenters, type, query }),
    [categories, costCenters, type, query]
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!open) return;
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      if (!open) return;
      const t = e.target as Node;
      if (rootRef.current && !rootRef.current.contains(t)) setOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [open]);

  const close = () => {
    setOpen(false);
    setQuery('');
  };

  // Conteúdo compartilhado entre bottom-sheet (mobile) e popover (desktop).
  const renderHeader = () => (
    <div className="px-4 pt-3 pb-3 border-b border-gray-100 bg-white shrink-0">
      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Procurar por nome, DRE ou subcategoria…"
            className="w-full pl-10 pr-9 py-2.5 text-[15px] bg-gray-50 border border-gray-200 rounded-xl focus:bg-white focus:ring-2 focus:ring-lucrai-200 outline-none"
            autoFocus
          />
          {query ? (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-gray-400 hover:text-gray-700 hover:bg-gray-100"
              aria-label="Limpar busca"
            >
              <X size={14} />
            </button>
          ) : null}
        </div>
        <button
          type="button"
          onClick={close}
          className="p-2 rounded-xl text-gray-500 hover:bg-gray-100 sm:hidden"
          aria-label="Fechar"
        >
          <X size={18} />
        </button>
      </div>
    </div>
  );

  const renderList = () => (
    <div
      className="flex-1 overflow-auto overscroll-contain py-1"
      role="listbox"
      aria-label="Centros de custo"
    >
      {items.length === 0 ? (
        <div className="px-4 py-10 text-center">
          {query ? (
            <>
              <div className="text-sm text-gray-700">
                Nada encontrado para <span className="font-semibold">"{query}"</span>
              </div>
              <button
                type="button"
                onClick={() => setQuery('')}
                className="mt-3 text-sm text-lucrai-600 hover:text-lucrai-700 font-medium"
              >
                Limpar busca
              </button>
            </>
          ) : (
            <div className="text-sm text-gray-500">
              Nenhum centro de custo cadastrado.
            </div>
          )}
        </div>
      ) : (
        items.map((it) => {
          const isSelected = it.id === value;
          return (
            <button
              key={it.id}
              type="button"
              className={`w-full text-left px-4 py-3 sm:py-2.5 transition-colors border-l-[3px] focus:outline-none focus:ring-2 focus:ring-inset focus:ring-lucrai-200 ${
                isSelected
                  ? 'border-l-lucrai-500 bg-lucrai-50'
                  : 'border-l-transparent bg-white hover:bg-gray-50'
              }`}
              onClick={() => {
                onChange(it.id);
                close();
              }}
              role="option"
              aria-selected={isSelected}
            >
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div
                    className={`text-[15px] truncate ${
                      isSelected ? 'text-gray-900 font-semibold' : 'text-gray-900 font-normal'
                    }`}
                  >
                    {it.label}
                  </div>
                  {it.breadcrumb ? (
                    <div className="text-[11px] text-gray-400 truncate mt-0.5">
                      {it.breadcrumb}
                    </div>
                  ) : null}
                </div>
                {isSelected && <Check size={16} className="text-lucrai-600 shrink-0" />}
              </div>
            </button>
          );
        })
      )}
    </div>
  );

  return (
    <div ref={rootRef} className="relative">
      <input
        type="text"
        disabled={disabled}
        title={disabled ? disabledHint : undefined}
        value={open ? query : selected?.name ?? ''}
        placeholder={placeholder}
        onFocus={() => {
          if (disabled) return;
          if (!open) {
            setQuery('');
            setOpen(true);
            onOpen?.();
          }
        }}
        onChange={(event) => {
          if (disabled) return;
          setQuery(event.target.value);
          if (!open) {
            setOpen(true);
            onOpen?.();
          }
        }}
        className={`w-full pl-3 pr-10 py-2.5 bg-gray-50 border-transparent border rounded-xl text-sm text-gray-800 placeholder:text-gray-400 ${
          disabled
            ? 'opacity-60 cursor-not-allowed'
            : 'hover:border-gray-300 focus:bg-white focus:border-gray-200 focus:outline-none focus:ring-2 focus:ring-lucrai-200'
        }`}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={open}
        aria-label="Centro de custo"
      />
      <ChevronDown className="pointer-events-none absolute right-3 top-3 text-gray-400" size={16} />

      {open && (
        <>
          {/* Mobile bottom-sheet — drag handle + backdrop forte + sombra elevada */}
          <div className="sm:hidden fixed inset-0 z-[80] flex items-end justify-center">
            <button
              type="button"
              className="absolute inset-0 bg-lucrai-900/50 animate-in fade-in duration-150"
              aria-label="Fechar"
              onClick={close}
            />
            <div className="relative w-full bg-white rounded-t-3xl overflow-hidden flex flex-col min-h-[60dvh] max-h-[85dvh] shadow-[0_-12px_40px_-8px_rgba(15,23,42,0.25)] animate-in slide-in-from-bottom-4 duration-200">
              {/* drag handle */}
              <div className="w-10 h-1 bg-gray-300 rounded-full mx-auto mt-2.5 mb-1 shrink-0" />
              {renderHeader()}
              {renderList()}
            </div>
          </div>

          {/* Desktop popover — ancorado abaixo do trigger, sem backdrop */}
          <div className="hidden sm:flex absolute z-[80] top-full left-0 right-0 mt-2 max-h-[420px] flex-col bg-white border border-gray-200 rounded-2xl shadow-[0_16px_40px_-8px_rgba(15,23,42,0.18)] overflow-hidden animate-in fade-in slide-in-from-top-2 duration-150">
            {renderList()}
          </div>
        </>
      )}
    </div>
  );
}
