import React, { useMemo, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronRight,
  ImagePlus,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react';
import { usePos } from '../store/PosContext';
import type { Ingredient, MenuItem, RecipeLine, Unit } from '../types';
import {
  expandCartToRecipeTotals,
  formatCurrency,
  getDisplayUnit,
  getUsableStock,
  toBaseQty,
  toBaseRate,
  toDisplayQty,
  toDisplayRate,
} from '../utils/inventory';

type RecipeCategoryFilter =
  | 'All'
  | "Today's Special"
  | 'Offers'
  | MenuItem['category'];

type ActiveStatusFilter = 'all' | 'active' | 'inactive' | 'low_margin';

const RECIPE_CATEGORIES: { label: RecipeCategoryFilter; tint: string }[] = [
  { label: 'All', tint: '#e0f2fe' },
  { label: "Today's Special", tint: '#fef3c7' },
  { label: 'Offers', tint: '#ffe4e6' },
  { label: 'Burgers', tint: '#ede9fe' },
  { label: 'Fries & Sides', tint: '#dcfce7' },
  { label: 'Wraps', tint: '#e0e7ff' },
  { label: 'Paninis', tint: '#fce7f3' },
  { label: 'Sandwiches', tint: '#f3e8ff' },
  { label: 'Momos', tint: '#ffedd5' },
  { label: 'Biryani', tint: '#fef9c3' },
  { label: 'Beverages', tint: '#cffafe' },
  { label: 'Combos', tint: '#f1f5f9' },
];

interface RecipesScreenProps {
  onShowToast: (msg: string) => void;
}

export const RecipesScreen: React.FC<RecipesScreenProps> = ({ onShowToast }) => {
  const {
    role,
    activeCounterId,
    menuItems,
    ingredients,
    batches,
    heldBills = [],
    modifiers = [],
    proposeOrAddMenuItem,
    approveMenuItem,
    toggleMenuItemActive,
    updateMenuRecipe,
    deleteMenuItem,
    addIngredient,
    updateIngredient,
    deleteIngredient,
  } = usePos();

  const [viewMode, setViewMode] = useState<'menu' | 'ingredients'>('menu');
  const [ingSearch, setIngSearch] = useState('');
  const [ingCatFilter, setIngCatFilter] = useState<'All' | Ingredient['category']>('All');
  const [selectedCategory, setSelectedCategory] =
    useState<RecipeCategoryFilter>('All');
  const [statusFilter, setStatusFilter] = useState<ActiveStatusFilter>('all');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [showAddModal, setShowAddModal] = useState(false);
  const [editingItem, setEditingItem] = useState<MenuItem | null>(null);
  const [showNewIngModal, setShowNewIngModal] = useState(false);
  const [editingIng, setEditingIng] = useState<Ingredient | null>(null);
  const [editIngName, setEditIngName] = useState('');
  const [editIngUnit, setEditIngUnit] = useState<Unit>('pcs');
  const [editIngCost, setEditIngCost] = useState('');
  const [editIngReorder, setEditIngReorder] = useState('');
  const [editIngCategory, setEditIngCategory] =
    useState<Ingredient['category']>('Frozen');

  const heldTotals = useMemo(() => {
    const combined = new Map<string, number>();
    for (const h of heldBills) {
      const billTotals = expandCartToRecipeTotals(h.items, menuItems, modifiers);
      for (const [ingId, qty] of billTotals.entries()) {
        combined.set(ingId, (combined.get(ingId) ?? 0) + qty);
      }
    }
    return combined;
  }, [heldBills, menuItems, modifiers]);

  // Add/Propose form state
  const [name, setName] = useState('');
  const [category, setCategory] = useState<MenuItem['category']>('Burgers');
  const [price, setPrice] = useState('99');
  const [priceInclGst, setPriceInclGst] = useState('103.95');
  const [gstRate, setGstRate] = useState('5');
  const [hsnCode, setHsnCode] = useState('21069099');
  const [foodType, setFoodType] = useState<'veg' | 'nonveg' | 'none'>('veg');
  const [isPackaged, setIsPackaged] = useState(false);
  const [packagedCost, setPackagedCost] = useState('10');
  const [image, setImage] = useState('');
  const [tag, setTag] = useState<'' | "Today's Special" | 'Offer'>('');
  const [offerText, setOfferText] = useState('');
  const [discountPrefix, setDiscountPrefix] = useState<'%' | '₹'>('%');
  const [discountValue, setDiscountValue] = useState('0');
  const [recipeLines, setRecipeLines] = useState<RecipeLine[]>([
    { ingredientId: ingredients[0]?.id || '', qty: 1 },
  ]);

  // Edit Item & BOM state
  const [editName, setEditName] = useState('');
  const [editCategory, setEditCategory] = useState<MenuItem['category']>('Burgers');
  const [editPrice, setEditPrice] = useState('');
  const [editPriceInclGst, setEditPriceInclGst] = useState('');
  const [editGstRate, setEditGstRate] = useState('5');
  const [editHsnCode, setEditHsnCode] = useState('21069099');
  const [editFoodType, setEditFoodType] = useState<'veg' | 'nonveg' | 'none'>('veg');
  const [editIsPackaged, setEditIsPackaged] = useState(false);
  const [editPackagedCost, setEditPackagedCost] = useState('10');
  const [editImage, setEditImage] = useState('');
  const [editTag, setEditTag] = useState<'' | "Today's Special" | 'Offer'>('');
  const [editOfferText, setEditOfferText] = useState('');
  const [editDiscountPrefix, setEditDiscountPrefix] = useState<'%' | '₹'>('%');
  const [editDiscountValue, setEditDiscountValue] = useState('0');
  const [editRecipe, setEditRecipe] = useState<RecipeLine[]>([]);

  // New Raw Ingredient state
  const [ingName, setIngName] = useState('');
  const [ingUnit, setIngUnit] = useState<Unit>('pcs');
  const [ingCost, setIngCost] = useState('10');
  const [ingReorder, setIngReorder] = useState('20');
  const [ingCategory, setIngCategory] =
    useState<Ingredient['category']>('Frozen');

  const handlePhotoFile = (
    file: File | undefined,
    setter: (val: string) => void
  ) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string') return;
      const rawDataUrl = reader.result;
      const img = new Image();
      img.onload = () => {
        const maxDim = 320;
        const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          setter(rawDataUrl);
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        const compressed = canvas.toDataURL('image/jpeg', 0.72);
        setter(compressed.length < rawDataUrl.length ? compressed : rawDataUrl);
      };
      img.onerror = () => setter(rawDataUrl);
      img.src = rawDataUrl;
    };
    reader.readAsDataURL(file);
  };

  const ensurePackagedIngredient = (
    itemName: string,
    menuCategory: MenuItem['category'],
    purchaseCost: number
  ): string => {
    const trimmed = itemName.trim();
    const ingCat: Ingredient['category'] =
      menuCategory === 'Beverages' ? 'Beverages' : 'Groceries';
    const existing = ingredients.find(
      (i) => i.name.trim().toLowerCase() === trimmed.toLowerCase() && i.unit === 'pcs'
    );
    if (existing) {
      updateIngredient(existing.id, {
        costPerUnit: purchaseCost,
        category: ingCat,
      });
      return existing.id;
    }
    const created = addIngredient({
      name: trimmed,
      unit: 'pcs',
      costPerUnit: purchaseCost,
      reorderLevel: 10,
      category: ingCat,
    });
    return created.id;
  };

  const handleOpenEdit = (item: MenuItem) => {
    const linkedIng =
      item.recipe.length === 1 && item.recipe[0].qty === 1
        ? ingredients.find((i) => i.id === item.recipe[0].ingredientId)
        : undefined;
    const looksPackaged =
      Boolean(linkedIng) &&
      linkedIng?.unit === 'pcs' &&
      linkedIng?.name.trim().toLowerCase() === item.name.trim().toLowerCase();

    setEditingItem(item);
    setEditName(item.name);
    setEditCategory(item.category);
    setEditPrice(String(item.price));
    setEditGstRate(String(item.gstRate ?? 5));
    setEditPriceInclGst(
      (item.price * (1 + (item.gstRate ?? 5) / 100)).toFixed(2)
    );
    setEditHsnCode(item.hsnCode || '21069099');
    setEditFoodType(item.foodType ?? (item.isVeg ? 'veg' : 'nonveg'));
    setEditIsPackaged(looksPackaged);
    setEditPackagedCost(linkedIng ? String(linkedIng.costPerUnit) : '10');
    setEditImage(item.image || '');
    setEditTag(item.tag || '');
    setEditOfferText(item.offerText || '');
    setEditDiscountPrefix(item.discountPrefix === '₹' ? '₹' : '%');
    setEditDiscountValue(String(item.discountValue ?? 0));
    setEditRecipe(item.recipe.map((r) => ({ ...r })));
  };

  const handleSaveNewItem = () => {
    if (role !== 'Manager' && role !== 'Admin') return;
    if (!name.trim()) return;
    const discVal = Math.max(0, parseFloat(discountValue) || 0);
    let finalRecipe = recipeLines.filter((r) => r.ingredientId && r.qty > 0);
    if (isPackaged) {
      const ingId = ensurePackagedIngredient(
        name,
        category,
        Math.max(0, parseFloat(packagedCost) || 0)
      );
      finalRecipe = [{ ingredientId: ingId, qty: 1 }];
    }
    proposeOrAddMenuItem({
      name: name.trim(),
      category,
      price: parseFloat(price) || 0,
      gstRate: parseFloat(gstRate) || 5,
      hsnCode: hsnCode.trim() || '21069099',
      isVeg: foodType !== 'nonveg',
      foodType,
      image: image.trim() || undefined,
      tag: tag || undefined,
      offerText: tag === 'Offer' && offerText.trim() ? offerText.trim() : undefined,
      discountValue: discVal > 0 ? discVal : undefined,
      discountPrefix: discVal > 0 ? discountPrefix : undefined,
      recipe: finalRecipe,
      availableModifiers: ['mod-cheese', 'mod-dip'],
    });
    onShowToast(
      isPackaged
        ? `${name} added to Menu, Inventory & Demand (1 pcs)`
        : `${name} added and Live`
    );
    setShowAddModal(false);
    setName('');
    setFoodType('veg');
    setIsPackaged(false);
    setPackagedCost('10');
    setImage('');
    setTag('');
    setOfferText('');
    setDiscountPrefix('%');
    setDiscountValue('0');
  };

  const handleSaveEdit = () => {
    if (!editingItem) return;
    const discVal = Math.max(0, parseFloat(editDiscountValue) || 0);
    const nextName = editName.trim() || editingItem.name;
    let finalRecipe = editRecipe.filter((r) => r.ingredientId && r.qty > 0);
    if (editIsPackaged) {
      const ingId = ensurePackagedIngredient(
        nextName,
        editCategory,
        Math.max(0, parseFloat(editPackagedCost) || 0)
      );
      finalRecipe = [{ ingredientId: ingId, qty: 1 }];
    }
    updateMenuRecipe(
      editingItem.id,
      finalRecipe,
      {
        name: nextName,
        category: editCategory,
        price: parseFloat(editPrice) || editingItem.price,
        gstRate: parseFloat(editGstRate) || 0,
        hsnCode: editHsnCode.trim() || editingItem.hsnCode || '21069099',
        isVeg: editFoodType !== 'nonveg',
        foodType: editFoodType,
        image: editImage.trim() || undefined,
        tag: editTag || undefined,
        offerText:
          editTag === 'Offer' && editOfferText.trim()
            ? editOfferText.trim()
            : undefined,
        discountValue: discVal > 0 ? discVal : 0,
        discountPrefix: discVal > 0 ? editDiscountPrefix : '%',
      }
    );
    onShowToast(`Updated recipe, photo & details for ${nextName}`);
    setEditingItem(null);
  };

  const handleCreateIngredient = () => {
    if (!ingName.trim()) return;
    const costDisplay = Math.max(0, parseFloat(ingCost) || 0);
    const reorderDisplay = Math.max(0, parseFloat(ingReorder) || 0);
    const created = addIngredient({
      name: ingName.trim(),
      unit: ingUnit,
      costPerUnit: toBaseRate(costDisplay, ingUnit),
      reorderLevel: toBaseQty(reorderDisplay, ingUnit),
      category: ingCategory,
    });
    onShowToast(`Added raw ingredient: ${created.name} (${getDisplayUnit(created.unit)})`);
    setShowNewIngModal(false);
    setIngName('');
    setIngCost('0');
    setIngReorder('10');
  };

  const handleOpenEditIng = (ing: Ingredient) => {
    setEditingIng(ing);
    setEditIngName(ing.name);
    setEditIngUnit(ing.unit);
    setEditIngCost(String(toDisplayRate(ing.costPerUnit, ing.unit)));
    setEditIngReorder(String(toDisplayQty(ing.reorderLevel, ing.unit)));
    setEditIngCategory(ing.category);
  };

  const handleSaveEditIng = () => {
    if (!editingIng || !editIngName.trim()) return;
    const costDisplay = Math.max(0, parseFloat(editIngCost) || 0);
    const reorderDisplay = Math.max(0, parseFloat(editIngReorder) || 0);
    updateIngredient(editingIng.id, {
      name: editIngName.trim(),
      unit: editIngUnit,
      costPerUnit: toBaseRate(costDisplay, editIngUnit),
      reorderLevel: toBaseQty(reorderDisplay, editIngUnit),
      category: editIngCategory,
    });
    onShowToast(`Updated ingredient: ${editIngName.trim()}`);
    setEditingIng(null);
  };

  const renderPriceSummary = (
    exclStr: string,
    gstStr: string,
    discPref: '%' | '₹',
    discValStr: string
  ) => {
    const base = Math.max(0, parseFloat(exclStr) || 0);
    const gst = Math.max(0, parseFloat(gstStr) || 0);
    const discVal = Math.max(0, parseFloat(discValStr) || 0);
    const netExcl =
      discVal > 0
        ? discPref === '₹'
          ? Math.max(0, base - discVal)
          : Math.max(0, base * (1 - discVal / 100))
        : base;
    const gstAmt = (netExcl * gst) / 100;
    const finalIncl = netExcl + gstAmt;

    return (
      <div
        style={{
          padding: '10px 12px',
          borderRadius: 10,
          background: '#f8fafc',
          border: '1px solid #e2e8f0',
          fontSize: 12.5,
          display: 'grid',
          gap: 4,
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
          <span className="muted">Base Price (Excl. GST)</span>
          <strong>{formatCurrency(base)}</strong>
        </div>
        {discVal > 0 && (
          <div style={{ display: 'flex', justifyContent: 'space-between', color: '#059669' }}>
            <span>
              After Discount ({discPref === '₹' ? `₹${discVal}` : `${discVal}%`})
            </span>
            <strong>{formatCurrency(netExcl)}</strong>
          </div>
        )}
        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
          <span className="muted">GST ({gst}%)</span>
          <span>+{formatCurrency(gstAmt)}</span>
        </div>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            borderTop: '1px dashed #cbd5e1',
            paddingTop: 5,
            marginTop: 2,
            fontSize: 13.5,
          }}
        >
          <strong>Customer Price (Incl. GST)</strong>
          <strong style={{ color: '#0f172a' }}>{formatCurrency(finalIncl)}</strong>
        </div>
      </div>
    );
  };

  const renderBomEditor = (
    lines: RecipeLine[],
    setLines: React.Dispatch<React.SetStateAction<RecipeLine[]>>
  ) => (
    <div className="bom-editor-box">
      <div className="bom-editor-head">
        <span>Ingredient</span>
        <span>Qty Reqd</span>
        <span>Unit</span>
        <span></span>
      </div>
      {lines.map((rl, idx) => {
        const selectedIng = ingredients.find((i) => i.id === rl.ingredientId);
        return (
          <div key={idx} className="bom-editor-row">
            <select
              className="input"
              value={rl.ingredientId}
              onChange={(e) =>
                setLines((prev) =>
                  prev.map((x, i) =>
                    i === idx ? { ...x, ingredientId: e.target.value } : x
                  )
                )
              }
            >
              {ingredients.map((ing) => (
                <option key={ing.id} value={ing.id}>
                  {ing.name}
                </option>
              ))}
            </select>
            <input
              type="number"
              min="0"
              step="any"
              className="input"
              placeholder="Qty Reqd"
              value={rl.qty}
              onChange={(e) =>
                setLines((prev) =>
                  prev.map((x, i) =>
                    i === idx
                      ? { ...x, qty: parseFloat(e.target.value) || 0 }
                      : x
                  )
                )
              }
            />
            <span className="bom-unit-cell">{selectedIng?.unit ?? '—'}</span>
            <button
              type="button"
              className="icon-btn danger"
              onClick={() =>
                setLines((prev) => prev.filter((_, i) => i !== idx))
              }
              title="Remove ingredient line"
            >
              <Trash2 size={14} />
            </button>
          </div>
        );
      })}
      <div className="bom-editor-actions">
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={() =>
            setLines((prev) => [
              ...prev,
              { ingredientId: ingredients[0]?.id || '', qty: 1 },
            ])
          }
        >
          + Add Ingredient Line
        </button>
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          onClick={() => setShowNewIngModal(true)}
        >
          + New Raw Ingredient
        </button>
      </div>
    </div>
  );

  const matchesCategory = (item: MenuItem, cat: RecipeCategoryFilter) =>
    cat === 'All' ||
    (cat === "Today's Special" && item.tag === "Today's Special") ||
    (cat === 'Offers' && item.tag === 'Offer') ||
    item.category === cat;

  const categoryFilteredItems = useMemo(
    () => menuItems.filter((item) => matchesCategory(item, selectedCategory)),
    [menuItems, selectedCategory]
  );

  const activeCount = useMemo(
    () => categoryFilteredItems.filter((item) => item.isActive !== false).length,
    [categoryFilteredItems]
  );
  const inactiveCount = categoryFilteredItems.length - activeCount;

  const getItemCostMetrics = (item: MenuItem) => {
    const bomCost = item.recipe.reduce((sum, line) => {
      const ing = ingredients.find((i) => i.id === line.ingredientId);
      return sum + (ing ? ing.costPerUnit * line.qty : 0);
    }, 0);
    const discVal = item.discountValue || 0;
    const discPref = item.discountPrefix === '₹' ? '₹' : '%';
    const effectivePrice =
      discVal > 0
        ? discPref === '₹'
          ? Math.max(0, item.price - discVal)
          : Math.max(0, item.price * (1 - discVal / 100))
        : item.price;
    const foodCostPct =
      effectivePrice > 0 ? Math.round((bomCost / effectivePrice) * 100) : 0;
    const marginPct =
      effectivePrice > 0
        ? Math.round(((effectivePrice - bomCost) / effectivePrice) * 100)
        : 0;
    return { bomCost, effectivePrice, foodCostPct, marginPct };
  };

  const lowMarginCount = useMemo(
    () =>
      categoryFilteredItems.filter((item) => getItemCostMetrics(item).foodCostPct > 40)
        .length,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [categoryFilteredItems, ingredients]
  );

  const avgFoodCostPct = useMemo(() => {
    const active = categoryFilteredItems.filter((item) => item.isActive !== false);
    if (active.length === 0) return 0;
    const total = active.reduce((s, item) => s + getItemCostMetrics(item).foodCostPct, 0);
    return Math.round(total / active.length);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [categoryFilteredItems, ingredients]);

  const displayedItems = useMemo(() => {
    if (statusFilter === 'active') {
      return categoryFilteredItems.filter((item) => item.isActive !== false);
    }
    if (statusFilter === 'inactive') {
      return categoryFilteredItems.filter((item) => item.isActive === false);
    }
    if (statusFilter === 'low_margin') {
      return categoryFilteredItems.filter(
        (item) => getItemCostMetrics(item).foodCostPct > 40
      );
    }
    return categoryFilteredItems;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [categoryFilteredItems, statusFilter, ingredients]);

  return (
    <div className="page-container">
      <div className="page-header">
        <div>
          <h2>Menu Catalog &amp; Recipes (BOM)</h2>
          <p className="muted">
            Click any menu row to expand its Recipe (Qty Reqd per serving).
            All consoles (<strong>Counter / Manager / Admin</strong>) can toggle
            items Active or Inactive. Only <strong>Manager / Admin</strong> can
            add or approve menu items.
          </p>
        </div>
        <div className="row-actions" style={{ alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
          {/* Slicer Button: Menu Items vs Ingredients */}
          <div
            role="group"
            aria-label="Catalog Slicer"
            style={{
              display: 'inline-flex',
              background: '#e2e8f0',
              padding: 3,
              borderRadius: 10,
              gap: 3,
            }}
          >
            <button
              type="button"
              onClick={() => setViewMode('menu')}
              style={{
                border: 'none',
                borderRadius: 8,
                padding: '6px 14px',
                fontSize: 13,
                fontWeight: 700,
                cursor: 'pointer',
                background: viewMode === 'menu' ? '#ffffff' : 'transparent',
                color: viewMode === 'menu' ? '#0f172a' : '#475569',
                boxShadow:
                  viewMode === 'menu' ? '0 1px 3px rgba(0,0,0,0.12)' : 'none',
              }}
            >
              Menu ({menuItems.length})
            </button>
            <button
              type="button"
              onClick={() => setViewMode('ingredients')}
              style={{
                border: 'none',
                borderRadius: 8,
                padding: '6px 14px',
                fontSize: 13,
                fontWeight: 700,
                cursor: 'pointer',
                background: viewMode === 'ingredients' ? '#ffffff' : 'transparent',
                color: viewMode === 'ingredients' ? '#0f172a' : '#475569',
                boxShadow:
                  viewMode === 'ingredients'
                    ? '0 1px 3px rgba(0,0,0,0.12)'
                    : 'none',
              }}
            >
              Ingredients ({ingredients.length})
            </button>
          </div>
          <button
            className="btn btn-secondary"
            onClick={() => setShowNewIngModal(true)}
          >
            <Plus size={16} /> New Raw Ingredient
          </button>
          {(role === 'Manager' || role === 'Admin') && (
            <button
              className="btn btn-primary"
              onClick={() => setShowAddModal(true)}
            >
              <Plus size={16} /> Add Menu Item
            </button>
          )}
        </div>
      </div>

      {viewMode === 'ingredients' ? (
        <div className="stack-md">
          <div
            className="card pad-md"
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              gap: 10,
              alignItems: 'center',
              justifyContent: 'space-between',
            }}
          >
            <input
              type="text"
              className="input"
              placeholder="Search ingredients..."
              value={ingSearch}
              onChange={(e) => setIngSearch(e.target.value)}
              style={{ maxWidth: 280 }}
            />
            <div className="category-pills" style={{ margin: 0 }}>
              {(
                [
                  'All',
                  'Frozen',
                  'Bakery',
                  'Dairy',
                  'Sauces',
                  'Veggies',
                  'Groceries',
                  'Beverages',
                  'Packaging',
                ] as const
              ).map((cat) => (
                <button
                  key={cat}
                  type="button"
                  className={`cat-pill ${ingCatFilter === cat ? 'active' : ''}`}
                  onClick={() => setIngCatFilter(cat)}
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>

          <div className="card table-card">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Ingredient Name</th>
                  <th>Category</th>
                  <th>Unit</th>
                  <th align="right">Cost / Unit</th>
                  <th align="right">Reorder Level</th>
                  <th align="center">Used in Recipes</th>
                  <th align="right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {ingredients
                  .filter(
                    (ing) =>
                      (ingCatFilter === 'All' || ing.category === ingCatFilter) &&
                      ing.name.toLowerCase().includes(ingSearch.trim().toLowerCase())
                  )
                  .map((ing) => {
                    const usedCount = menuItems.filter((m) =>
                      m.recipe.some((r) => r.ingredientId === ing.id)
                    ).length;
                    const dispUnit = getDisplayUnit(ing.unit);
                    return (
                      <tr key={ing.id}>
                        <td>
                          <strong>{ing.name}</strong>
                        </td>
                        <td>
                          <span className="pill pill-slate">{ing.category}</span>
                        </td>
                        <td className="muted">
                          {dispUnit}
                        </td>
                        <td align="right" style={{ fontWeight: 700 }}>
                          {formatCurrency(toDisplayRate(ing.costPerUnit, ing.unit))}/
                          {dispUnit}
                        </td>
                        <td align="right">
                          {toDisplayQty(ing.reorderLevel, ing.unit)} {dispUnit}
                        </td>
                        <td align="center">
                          <span className="pill pill-blue">{usedCount} items</span>
                        </td>
                        <td align="right">
                          {role === 'Admin' ? (
                            <div className="row-actions justify-end">
                              <button
                                type="button"
                                className="btn btn-secondary btn-sm"
                                onClick={() => handleOpenEditIng(ing)}
                              >
                                <Pencil size={13} /> Edit
                              </button>
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm text-red"
                                onClick={() => {
                                  if (
                                    window.confirm(
                                      `Delete ingredient "${ing.name}"?${
                                        usedCount > 0
                                          ? ` It will also be removed from ${usedCount} recipe(s).`
                                          : ''
                                      }`
                                    )
                                  ) {
                                    deleteIngredient(ing.id);
                                    onShowToast(`Deleted ingredient: ${ing.name}`);
                                  }
                                }}
                                title="Delete Ingredient"
                              >
                                <Trash2 size={14} />
                              </button>
                            </div>
                          ) : (
                            <span className="muted">Admin only</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <>

      {/* Summary Filter Cards (All / Active / Inactive) */}
      <div className="recipes-summary-grid">
        <button
          type="button"
          className={`recipes-summary-card filter-all ${
            statusFilter === 'all' ? 'active' : ''
          }`}
          onClick={() => setStatusFilter('all')}
        >
          <div>
            <div className="recipes-summary-label">
              <span className="status-dot blue" />
              All Items
            </div>
            <div className="muted" style={{ fontSize: 11, marginTop: 2 }}>
              {selectedCategory === 'All' ? 'Full catalog' : selectedCategory}
            </div>
          </div>
          <span className="recipes-summary-count">
            {categoryFilteredItems.length}
          </span>
        </button>

        <button
          type="button"
          className={`recipes-summary-card filter-active ${
            statusFilter === 'active' ? 'active' : ''
          }`}
          onClick={() =>
            setStatusFilter((prev) => (prev === 'active' ? 'all' : 'active'))
          }
        >
          <div>
            <div className="recipes-summary-label">
              <span className="status-dot green" />
              Active (In Billing)
            </div>
            <div className="muted" style={{ fontSize: 11, marginTop: 2 }}>
              Click to filter active items
            </div>
          </div>
          <span className="recipes-summary-count text-green">
            {activeCount}
          </span>
        </button>

        <button
          type="button"
          className={`recipes-summary-card filter-inactive ${
            statusFilter === 'inactive' ? 'active' : ''
          }`}
          onClick={() =>
            setStatusFilter((prev) =>
              prev === 'inactive' ? 'all' : 'inactive'
            )
          }
        >
          <div>
            <div className="recipes-summary-label">
              <span className="status-dot red" />
              Inactive (Hidden from Billing)
            </div>
            <div className="muted" style={{ fontSize: 11, marginTop: 2 }}>
              Shown in Out of Stock &amp; Inactive
            </div>
          </div>
          <span className="recipes-summary-count" style={{ color: '#dc2626' }}>
            {inactiveCount}
          </span>
        </button>
        <button
          type="button"
          className={`recipes-summary-card ${
            statusFilter === 'low_margin' ? 'active' : ''
          }`}
          onClick={() =>
            setStatusFilter((prev) =>
              prev === 'low_margin' ? 'all' : 'low_margin'
            )
          }
          title="Items with Food Cost > 40% (Margin < 60%)"
        >
          <div>
            <div className="recipes-summary-label">
              <span
                className="status-dot"
                style={{ background: lowMarginCount > 0 ? '#f59e0b' : '#16a34a' }}
              />
              Low Margin Alerts (FC &gt; 40%)
            </div>
            <div className="muted" style={{ fontSize: 11, marginTop: 2 }}>
              Avg Food Cost: <strong>{avgFoodCostPct}%</strong>
            </div>
          </div>
          <span
            className="recipes-summary-count"
            style={{ color: lowMarginCount > 0 ? '#d97706' : '#16a34a' }}
          >
            {lowMarginCount}
          </span>
        </button>
      </div>

      {/* Left Category Sidebar + Right Menu Table */}
      <div className="recipes-layout">
        <aside className="recipes-cat-sidebar" aria-label="Recipe Categories">
          {RECIPE_CATEGORIES.map((cat) => {
            const count = menuItems.filter((item) =>
              matchesCategory(item, cat.label)
            ).length;
            const isSelected = selectedCategory === cat.label;
            return (
              <button
                key={cat.label}
                type="button"
                className={`recipes-cat-btn ${isSelected ? 'active' : ''}`}
                style={{ backgroundColor: cat.tint }}
                onClick={() => setSelectedCategory(cat.label)}
              >
                <span>{cat.label}</span>
                <span className="recipes-cat-count">{count}</span>
              </button>
            );
          })}
        </aside>

        {/* Tabular Menu Catalog */}
        <div className="card table-card">
          <table className="data-table">
            <thead>
              <tr>
                <th style={{ width: 54 }}>Photo</th>
                <th>Item Name</th>
                <th>Category</th>
                <th>Tag</th>
                <th align="right">Sell Price</th>
                <th align="right">Incl. GST</th>
                <th align="right">Discount</th>
                <th align="right">BOM Cost</th>
                <th align="right">Margin</th>
                <th>GST / HSN</th>
                <th>Approval</th>
                <th>Active / Inactive</th>
                <th>Recipe</th>
                <th align="right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {displayedItems.length === 0 ? (
                <tr>
                  <td colSpan={14} className="empty-state">
                    No menu items match this category / status filter.
                  </td>
                </tr>
              ) : (
                displayedItems.map((item) => {
              const isExpanded = expandedId === item.id;
              const isActive = item.isActive !== false;
              const { bomCost, effectivePrice, foodCostPct, marginPct } = getItemCostMetrics(item);
              const discVal = item.discountValue || 0;
              const discPref = item.discountPrefix === '₹' ? '₹' : '%';
              const shortageIngredients = item.recipe
                .map((line) => {
                  const ing = ingredients.find((i) => i.id === line.ingredientId);
                  const avail = getUsableStock(batches, line.ingredientId, activeCounterId);
                  return {
                    name: ing?.name ?? line.ingredientId,
                    isShort: avail < line.qty,
                  };
                })
                .filter((x) => x.isShort);

              return (
                <React.Fragment key={item.id}>
                  <tr
                    className={`menu-table-row ${isExpanded ? 'expanded' : ''}`}
                    onClick={() =>
                      setExpandedId(isExpanded ? null : item.id)
                    }
                  >
                    <td>
                      {item.image ? (
                        <img
                          src={item.image}
                          alt={item.name}
                          className="table-thumb"
                        />
                      ) : (
                        <div className="table-thumb-placeholder">No Img</div>
                      )}
                    </td>
                    <td>
                      <div className="tile-title-row">
                        {item.foodType !== 'none' && (
                          <span
                            className={`fssai-mark ${
                              item.isVeg ? 'veg' : 'nonveg'
                            }`}
                          />
                        )}
                        <strong>{item.name}</strong>
                      </div>
                    </td>
                    <td>{item.category}</td>
                    <td>
                      {item.tag ? (
                        <span
                          className={`pill ${
                            item.tag === "Today's Special"
                              ? 'pill-amber'
                              : 'pill-red'
                          }`}
                        >
                          {item.tag}
                          {item.offerText ? ` • ${item.offerText}` : ''}
                        </span>
                      ) : (
                        <span className="muted">—</span>
                      )}
                    </td>
                    <td align="right">
                      <strong>{formatCurrency(item.price)}</strong>
                    </td>
                    <td align="right">
                      <strong>
                        {formatCurrency(
                          effectivePrice * (1 + (item.gstRate || 0) / 100)
                        )}
                      </strong>
                      {discVal > 0 && (
                        <div className="muted" style={{ fontSize: 11 }}>
                          MRP: {formatCurrency(item.price * (1 + (item.gstRate || 0) / 100))}
                        </div>
                      )}
                    </td>
                    <td align="right">
                      {discVal > 0 ? (
                        <span className="pill pill-green" style={{ fontWeight: 700 }}>
                          {discPref === '₹' ? `₹${discVal}` : `${discVal}%`}
                        </span>
                      ) : (
                        <span className="muted">—</span>
                      )}
                    </td>
                    <td align="right">{formatCurrency(bomCost)}</td>
                    <td align="right">
                      <span
                        className="font-bold"
                        style={{
                          color:
                            foodCostPct > 40
                              ? '#dc2626'
                              : foodCostPct > 30
                                ? '#d97706'
                                : '#16a34a',
                        }}
                      >
                        {marginPct}%
                      </span>
                      <div
                        className="muted"
                        style={{
                          fontSize: 10.5,
                          color: foodCostPct > 40 ? '#dc2626' : undefined,
                          fontWeight: foodCostPct > 40 ? 700 : undefined,
                        }}
                      >
                        FC: {foodCostPct}%
                      </div>
                    </td>
                    <td className="muted">
                      {item.gstRate}% • {item.hsnCode}
                    </td>
                    <td>
                      <span
                        className={`pill ${
                          item.status === 'Live' ? 'pill-green' : 'pill-amber'
                        }`}
                      >
                        {item.status}
                      </span>
                    </td>
                    <td onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        className={`active-toggle-btn ${
                          isActive ? 'is-active' : 'is-inactive'
                        }`}
                        onClick={() => {
                          toggleMenuItemActive(item.id);
                          onShowToast(
                            `${item.name} marked ${
                              isActive ? 'Inactive' : 'Active'
                            }`
                          );
                        }}
                        title={`Click to mark ${
                          isActive ? 'Inactive' : 'Active'
                        }`}
                      >
                        <span
                          className={`status-dot ${isActive ? 'green' : 'red'}`}
                        />
                        {isActive ? 'Active' : 'Inactive'}
                      </button>
                      {(item.lastActiveBy || item.lastInactiveBy) && (
                        <div className="active-audit-meta">
                          {item.lastActiveBy && (
                            <div>Last Active by: {item.lastActiveBy}</div>
                          )}
                          {item.lastInactiveBy && (
                            <div>Last Inactive by: {item.lastInactiveBy}</div>
                          )}
                        </div>
                      )}
                      {shortageIngredients.length > 0 && (
                        <div
                          style={{
                            marginTop: 4,
                            fontSize: 11,
                            fontWeight: 600,
                            color: '#dc2626',
                          }}
                        >
                          Offline (Stock Out):{' '}
                          {shortageIngredients.map((s) => s.name).join(', ')}
                        </div>
                      )}
                    </td>
                    <td>
                      <span className="recipe-expand-pill">
                        {isExpanded ? (
                          <ChevronDown size={14} />
                        ) : (
                          <ChevronRight size={14} />
                        )}
                        {item.recipe.length} items
                      </span>
                    </td>
                    <td
                      align="right"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="row-actions justify-end">
                        {item.status === 'Pending approval' &&
                          role !== 'Counter' && (
                            <button
                              className="btn btn-success btn-sm"
                              onClick={() => {
                                approveMenuItem(item.id);
                                onShowToast(
                                  `${item.name} approved & now Live on POS!`
                                );
                              }}
                            >
                              <Check size={14} /> Approve
                            </button>
                          )}
                        {role === 'Admin' && (
                          <>
                            <button
                              className="btn btn-secondary btn-sm"
                              onClick={() => handleOpenEdit(item)}
                            >
                              <Pencil size={13} /> Edit
                            </button>
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm text-red"
                              onClick={() => {
                                if (
                                  window.confirm(
                                    `Delete menu item "${item.name}"?`
                                  )
                                ) {
                                  deleteMenuItem(item.id);
                                  onShowToast(`Deleted menu item: ${item.name}`);
                                }
                              }}
                              title="Delete Menu Item"
                            >
                              <Trash2 size={14} />
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>

                  {isExpanded && (
                    <tr className="recipe-expand-row">
                      <td colSpan={14}>
                        <div className="expanded-bom-wrap">
                          <div className="expanded-bom-title">
                            Recipe BOM for 1 × {item.name}
                          </div>
                          <table className="data-table compact">
                            <thead>
                              <tr>
                                <th>Ingredient</th>
                                <th align="right">Qty Reqd</th>
                                <th>Unit</th>
                                <th align="right">Available Stock</th>
                                <th align="right">Qty Held</th>
                                <th align="center">Status</th>
                                <th align="right">Cost / Unit</th>
                                <th align="right">Line Cost</th>
                              </tr>
                            </thead>
                            <tbody>
                              {item.recipe.map((line, i) => {
                                const ing = ingredients.find(
                                  (x) => x.id === line.ingredientId
                                );
                                const lineCost = ing
                                  ? ing.costPerUnit * line.qty
                                  : 0;
                                const avail = getUsableStock(
                                  batches,
                                  line.ingredientId,
                                  activeCounterId
                                );
                                const held = heldTotals.get(line.ingredientId) ?? 0;
                                const isShort = avail < line.qty;
                                const dispUnit = ing ? getDisplayUnit(ing.unit) : '—';
                                return (
                                  <tr key={i}>
                                    <td>{ing?.name ?? line.ingredientId}</td>
                                    <td align="right">
                                      <strong>
                                        {ing ? toDisplayQty(line.qty, ing.unit) : line.qty}
                                      </strong>
                                    </td>
                                    <td>{dispUnit}</td>
                                    <td align="right">
                                      <span className={isShort ? 'text-red font-bold' : ''}>
                                        {ing ? `${toDisplayQty(avail, ing.unit)} ${dispUnit}` : '—'}
                                      </span>
                                    </td>
                                    <td align="right">
                                      {held > 0 && ing ? (
                                        <span className="pill pill-amber">
                                          {toDisplayQty(held, ing.unit)} {dispUnit}
                                        </span>
                                      ) : (
                                        <span className="muted">—</span>
                                      )}
                                    </td>
                                    <td align="center">
                                      {isShort ? (
                                        <span className="pill pill-red">
                                          Offline (Stock Out)
                                        </span>
                                      ) : (
                                        <span className="pill pill-green">OK</span>
                                      )}
                                    </td>
                                    <td align="right">
                                      {ing
                                        ? `${formatCurrency(toDisplayRate(ing.costPerUnit, ing.unit))}/${dispUnit}`
                                        : '—'}
                                    </td>
                                    <td align="right">
                                      {formatCurrency(lineCost)}
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      </td>
                    </tr>
                  )}
                </React.Fragment>
                );
              })
              )}
            </tbody>
          </table>
        </div>
      </div>
        </>
      )}

      {/* Add / Propose Modal */}
      {showAddModal && (
        <div className="modal-backdrop" onClick={() => setShowAddModal(false)}>
          <div
            className="modal-card modal-wide"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header">
              <h3>
                {role === 'Counter'
                  ? 'Propose New Menu Item (Pending Approval)'
                  : 'Add New Menu Item'}
              </h3>
            </div>
            <div className="stack-md">
              <div className="grid-2">
                <label className="field">
                  <span>Item Name</span>
                  <input
                    className="input"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Peri-Peri Veg Wrap"
                  />
                </label>
                <label className="field">
                  <span>Food Type (FSSAI)</span>
                  <select
                    className="input"
                    value={foodType}
                    onChange={(e) =>
                      setFoodType(e.target.value as 'veg' | 'nonveg' | 'none')
                    }
                  >
                    <option value="veg">Veg (Green Dot)</option>
                    <option value="nonveg">Non-Veg (Red Dot)</option>
                    <option value="none">N/A (Water / Packaged)</option>
                  </select>
                </label>
              </div>

              <div className="grid-3">
                <label className="field">
                  <span>Price Excl. GST (₹)</span>
                  <input
                    type="number"
                    step="any"
                    className="input"
                    value={price}
                    onChange={(e) => {
                      const val = e.target.value;
                      setPrice(val);
                      const n = parseFloat(val);
                      const g = parseFloat(gstRate) || 0;
                      setPriceInclGst(
                        Number.isFinite(n) ? (n * (1 + g / 100)).toFixed(2) : ''
                      );
                    }}
                  />
                </label>
                <label className="field">
                  <span>Price Incl. GST (₹)</span>
                  <input
                    type="number"
                    step="any"
                    className="input"
                    value={priceInclGst}
                    onChange={(e) => {
                      const val = e.target.value;
                      setPriceInclGst(val);
                      const n = parseFloat(val);
                      const g = parseFloat(gstRate) || 0;
                      setPrice(
                        Number.isFinite(n) ? (n / (1 + g / 100)).toFixed(2) : ''
                      );
                    }}
                  />
                </label>
                <label className="field">
                  <span>GST %</span>
                  <input
                    type="number"
                    step="any"
                    className="input"
                    value={gstRate}
                    onChange={(e) => {
                      const val = e.target.value;
                      setGstRate(val);
                      const excl = parseFloat(price);
                      const g = parseFloat(val) || 0;
                      if (Number.isFinite(excl)) {
                        setPriceInclGst((excl * (1 + g / 100)).toFixed(2));
                      }
                    }}
                  />
                </label>
              </div>

              <div className="grid-2">
                <label className="field">
                  <span>Category</span>
                  <select
                    className="input"
                    value={category}
                    onChange={(e) =>
                      setCategory(e.target.value as MenuItem['category'])
                    }
                  >
                    <option value="Burgers">Burgers</option>
                    <option value="Fries & Sides">Fries &amp; Sides</option>
                    <option value="Wraps">Wraps</option>
                    <option value="Paninis">Paninis</option>
                    <option value="Sandwiches">Sandwiches</option>
                    <option value="Momos">Momos</option>
                    <option value="Biryani">Biryani</option>
                    <option value="Beverages">Beverages</option>
                    <option value="Combos">Combos</option>
                  </select>
                </label>
                <label className="field">
                  <span>HSN Code</span>
                  <input
                    className="input"
                    value={hsnCode}
                    onChange={(e) => setHsnCode(e.target.value)}
                  />
                </label>
              </div>

              <div className="grid-2">
                <label className="field">
                  <span>Promo Tag</span>
                  <select
                    className="input"
                    value={tag}
                    onChange={(e) =>
                      setTag(
                        e.target.value as '' | "Today's Special" | 'Offer'
                      )
                    }
                  >
                    <option value="">None</option>
                    <option value="Today's Special">Today&apos;s Special</option>
                    <option value="Offer">Offer</option>
                  </select>
                </label>
                <label className="field">
                  <span>Offer Label (if Offer)</span>
                  <input
                    className="input"
                    value={offerText}
                    onChange={(e) => setOfferText(e.target.value)}
                    placeholder="e.g. Save ₹20"
                    disabled={tag !== 'Offer'}
                  />
                </label>
              </div>

              <div className="grid-2">
                <label className="field">
                  <span>Discount Prefix</span>
                  <select
                    className="input"
                    value={discountPrefix}
                    onChange={(e) => setDiscountPrefix(e.target.value as '%' | '₹')}
                  >
                    <option value="%">% (Percentage)</option>
                    <option value="₹">₹ (Flat Amount)</option>
                  </select>
                </label>
                <label className="field">
                  <span>Discount ({discountPrefix})</span>
                  <input
                    type="number"
                    min={0}
                    step="any"
                    className="input"
                    value={discountValue}
                    onChange={(e) => setDiscountValue(e.target.value)}
                    placeholder="0"
                  />
                </label>
              </div>

              {/* Photo Upload / URL */}
              <div className="photo-field-box">
                <div className="field" style={{ flex: 1 }}>
                  <span>Item Photo (Paste URL or Upload)</span>
                  <div className="row-actions">
                    <input
                      className="input"
                      value={image}
                      onChange={(e) => setImage(e.target.value)}
                      placeholder="https://... or upload image"
                    />
                    <label className="btn btn-secondary btn-sm upload-btn">
                      <ImagePlus size={14} /> Upload
                      <input
                        type="file"
                        accept="image/*"
                        hidden
                        onChange={(e) =>
                          handlePhotoFile(e.target.files?.[0], setImage)
                        }
                      />
                    </label>
                  </div>
                </div>
                {image && (
                  <img src={image} alt="Preview" className="photo-preview" />
                )}
              </div>

              {renderPriceSummary(price, gstRate, discountPrefix, discountValue)}

              <div>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontWeight: 600, marginBottom: 8 }}>
                  <input
                    type="checkbox"
                    checked={isPackaged}
                    onChange={(e) => setIsPackaged(e.target.checked)}
                  />
                  <span>Packaged / Direct-Sale Item (Track as 1 pcs in Inventory &amp; Demand)</span>
                </label>
                {isPackaged ? (
                  <div style={{ padding: 10, borderRadius: 8, background: '#f8fafc', border: '1px solid #e2e8f0' }}>
                    <label className="field" style={{ maxWidth: 220 }}>
                      <span>Purchase Cost per pc (₹)</span>
                      <input
                        type="number"
                        min={0}
                        step="any"
                        className="input"
                        value={packagedCost}
                        onChange={(e) => setPackagedCost(e.target.value)}
                      />
                    </label>
                    <div className="muted" style={{ fontSize: 11.5, marginTop: 6 }}>
                      Automatically creates &amp; links a <strong>1 pcs</strong> stock item so it reflects in Menu (BOM Cost &amp; Margin), Inventory, and Demand immediately.
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="bom-title">Recipe Ingredients (BOM)</div>
                    {renderBomEditor(recipeLines, setRecipeLines)}
                  </>
                )}
              </div>
            </div>
            <div className="modal-actions">
              <button
                className="btn btn-ghost"
                onClick={() => setShowAddModal(false)}
              >
                Cancel
              </button>
              <button className="btn btn-primary" onClick={handleSaveNewItem}>
                {role === 'Counter' ? 'Submit for Approval' : 'Save Item'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit BOM & Photo Modal (Admin) */}
      {editingItem && (
        <div className="modal-backdrop" onClick={() => setEditingItem(null)}>
          <div
            className="modal-card modal-wide"
            style={{ width: 'min(96vw, 1120px)', maxWidth: '96vw' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header">
              <h3>Edit Item &amp; Recipe — {editingItem.name}</h3>
            </div>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))',
                gap: 20,
                alignItems: 'start',
              }}
            >
              <div className="stack-md">
              <label className="field">
                <span>Item Name</span>
                <input
                  className="input"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  placeholder="Menu item name"
                />
              </label>
              <div className="grid-3">
                <label className="field">
                  <span>Price Excl. GST (₹)</span>
                  <input
                    type="number"
                    step="any"
                    className="input"
                    value={editPrice}
                    onChange={(e) => {
                      const val = e.target.value;
                      setEditPrice(val);
                      const n = parseFloat(val);
                      const g = parseFloat(editGstRate) || 0;
                      setEditPriceInclGst(
                        Number.isFinite(n) ? (n * (1 + g / 100)).toFixed(2) : ''
                      );
                    }}
                  />
                </label>
                <label className="field">
                  <span>Price Incl. GST (₹)</span>
                  <input
                    type="number"
                    step="any"
                    className="input"
                    value={editPriceInclGst}
                    onChange={(e) => {
                      const val = e.target.value;
                      setEditPriceInclGst(val);
                      const n = parseFloat(val);
                      const g = parseFloat(editGstRate) || 0;
                      setEditPrice(
                        Number.isFinite(n) ? (n / (1 + g / 100)).toFixed(2) : ''
                      );
                    }}
                  />
                </label>
                <label className="field">
                  <span>GST %</span>
                  <input
                    type="number"
                    step="any"
                    className="input"
                    value={editGstRate}
                    onChange={(e) => {
                      const val = e.target.value;
                      setEditGstRate(val);
                      const excl = parseFloat(editPrice);
                      const g = parseFloat(val) || 0;
                      if (Number.isFinite(excl)) {
                        setEditPriceInclGst((excl * (1 + g / 100)).toFixed(2));
                      }
                    }}
                  />
                </label>
              </div>

              <div className="grid-2">
                <label className="field">
                  <span>Category</span>
                  <select
                    className="input"
                    value={editCategory}
                    onChange={(e) =>
                      setEditCategory(e.target.value as MenuItem['category'])
                    }
                  >
                    <option value="Burgers">Burgers</option>
                    <option value="Fries & Sides">Fries &amp; Sides</option>
                    <option value="Wraps">Wraps</option>
                    <option value="Paninis">Paninis</option>
                    <option value="Sandwiches">Sandwiches</option>
                    <option value="Momos">Momos</option>
                    <option value="Biryani">Biryani</option>
                    <option value="Beverages">Beverages</option>
                    <option value="Combos">Combos</option>
                  </select>
                </label>
                <label className="field">
                  <span>HSN Code</span>
                  <input
                    className="input"
                    value={editHsnCode}
                    onChange={(e) => setEditHsnCode(e.target.value)}
                  />
                </label>
              </div>

              <div className="grid-2">
                <label className="field">
                  <span>Food Type (FSSAI)</span>
                  <select
                    className="input"
                    value={editFoodType}
                    onChange={(e) =>
                      setEditFoodType(e.target.value as 'veg' | 'nonveg' | 'none')
                    }
                  >
                    <option value="veg">Veg</option>
                    <option value="nonveg">Non-Veg</option>
                    <option value="none">N/A (Water / Packaged)</option>
                  </select>
                </label>
                <label className="field">
                  <span>Promo Tag</span>
                  <select
                    className="input"
                    value={editTag}
                    onChange={(e) =>
                      setEditTag(
                        e.target.value as '' | "Today's Special" | 'Offer'
                      )
                    }
                  >
                    <option value="">None</option>
                    <option value="Today's Special">Today&apos;s Special</option>
                    <option value="Offer">Offer</option>
                  </select>
                </label>
              </div>

              {editTag === 'Offer' && (
                <label className="field">
                  <span>Offer Label</span>
                  <input
                    className="input"
                    value={editOfferText}
                    onChange={(e) => setEditOfferText(e.target.value)}
                    placeholder="e.g. Hot Deal / Save ₹20"
                  />
                </label>
              )}

              <div className="grid-2">
                <label className="field">
                  <span>Discount Prefix</span>
                  <select
                    className="input"
                    value={editDiscountPrefix}
                    onChange={(e) => setEditDiscountPrefix(e.target.value as '%' | '₹')}
                  >
                    <option value="%">% (Percentage)</option>
                    <option value="₹">₹ (Flat Amount)</option>
                  </select>
                </label>
                <label className="field">
                  <span>Discount ({editDiscountPrefix})</span>
                  <input
                    type="number"
                    min={0}
                    step="any"
                    className="input"
                    value={editDiscountValue}
                    onChange={(e) => setEditDiscountValue(e.target.value)}
                    placeholder="0"
                  />
                </label>
              </div>

              <div className="photo-field-box">
                <div className="field" style={{ flex: 1 }}>
                  <span>Item Photo (Paste URL or Upload)</span>
                  <div className="row-actions">
                    <input
                      className="input"
                      value={editImage}
                      onChange={(e) => setEditImage(e.target.value)}
                      placeholder="https://... or upload image"
                    />
                    <label className="btn btn-secondary btn-sm upload-btn">
                      <ImagePlus size={14} /> Upload
                      <input
                        type="file"
                        accept="image/*"
                        hidden
                        onChange={(e) =>
                          handlePhotoFile(e.target.files?.[0], setEditImage)
                        }
                      />
                    </label>
                  </div>
                </div>
                {editImage && (
                  <img src={editImage} alt="Preview" className="photo-preview" />
                )}
              </div>

              {renderPriceSummary(
                editPrice,
                editGstRate,
                editDiscountPrefix,
                editDiscountValue
              )}
              </div>

              <div style={{ maxHeight: '62vh', overflowY: 'auto', paddingRight: 4 }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontWeight: 600, marginBottom: 8 }}>
                  <input
                    type="checkbox"
                    checked={editIsPackaged}
                    onChange={(e) => setEditIsPackaged(e.target.checked)}
                  />
                  <span>Packaged / Direct-Sale Item (1 pcs Stock in Inventory &amp; Demand)</span>
                </label>
                {editIsPackaged ? (
                  <div style={{ padding: 12, borderRadius: 8, background: '#f8fafc', border: '1px solid #e2e8f0' }}>
                    <label className="field" style={{ maxWidth: 220 }}>
                      <span>Purchase Cost per pc (₹)</span>
                      <input
                        type="number"
                        min={0}
                        step="any"
                        className="input"
                        value={editPackagedCost}
                        onChange={(e) => setEditPackagedCost(e.target.value)}
                      />
                    </label>
                    <div className="muted" style={{ fontSize: 11.5, marginTop: 6 }}>
                      Updates/links a <strong>1 pcs</strong> stock item in Inventory &amp; Demand and sets BOM Cost automatically.
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="bom-title">Recipe Lines (Qty Reqd per 1 serving)</div>
                    {renderBomEditor(editRecipe, setEditRecipe)}
                  </>
                )}
              </div>
            </div>
            <div className="modal-actions">
              <button
                className="btn btn-ghost"
                onClick={() => setEditingItem(null)}
              >
                Cancel
              </button>
              <button className="btn btn-primary" onClick={handleSaveEdit}>
                Save Changes
              </button>
            </div>
          </div>
        </div>
      )}

      {/* New Raw Ingredient Modal */}
      {showNewIngModal && (
        <div
          className="modal-backdrop"
          onClick={() => setShowNewIngModal(false)}
        >
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>Add New Raw Ingredient</h3>
            </div>
            <div className="stack-md">
              <label className="field">
                <span>Ingredient Name</span>
                <input
                  className="input"
                  value={ingName}
                  onChange={(e) => setIngName(e.target.value)}
                  placeholder="e.g. Mint Chutney / Schezwan Sauce"
                  autoFocus
                />
              </label>
              <div className="grid-2">
                <label className="field">
                  <span>Base Unit</span>
                  <select
                    className="input"
                    value={ingUnit}
                    onChange={(e) => setIngUnit(e.target.value as Unit)}
                  >
                    <option value="pcs">pcs</option>
                    <option value="g">g (grams)</option>
                    <option value="ml">ml</option>
                  </select>
                </label>
                <label className="field">
                  <span>Category</span>
                  <select
                    className="input"
                    value={ingCategory}
                    onChange={(e) =>
                      setIngCategory(e.target.value as Ingredient['category'])
                    }
                  >
                    <option value="Frozen">Frozen</option>
                    <option value="Bakery">Bakery</option>
                    <option value="Dairy">Dairy</option>
                    <option value="Sauces">Sauces</option>
                    <option value="Veggies">Veggies</option>
                    <option value="Groceries">Groceries</option>
                    <option value="Beverages">Beverages</option>
                    <option value="Packaging">Packaging</option>
                  </select>
                </label>
              </div>
              <div className="grid-2">
                <label className="field">
                  <span>Cost per {getDisplayUnit(ingUnit)} (₹)</span>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    className="input"
                    value={ingCost}
                    onChange={(e) => setIngCost(e.target.value)}
                    placeholder="e.g. 120"
                  />
                </label>
                <label className="field">
                  <span>Reorder Level ({getDisplayUnit(ingUnit)})</span>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    className="input"
                    value={ingReorder}
                    onChange={(e) => setIngReorder(e.target.value)}
                    placeholder="e.g. 5"
                  />
                </label>
              </div>
            </div>
            <div className="modal-actions">
              <button
                className="btn btn-ghost"
                onClick={() => setShowNewIngModal(false)}
              >
                Cancel
              </button>
              <button
                className="btn btn-primary"
                onClick={handleCreateIngredient}
              >
                Add Ingredient
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Raw Ingredient Modal (Admin) */}
      {editingIng && (
        <div
          className="modal-backdrop"
          onClick={() => setEditingIng(null)}
        >
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>Edit Ingredient — {editingIng.name}</h3>
            </div>
            <div className="stack-md">
              <label className="field">
                <span>Ingredient Name</span>
                <input
                  className="input"
                  value={editIngName}
                  onChange={(e) => setEditIngName(e.target.value)}
                  autoFocus
                />
              </label>
              <div className="grid-2">
                <label className="field">
                  <span>Base Unit</span>
                  <select
                    className="input"
                    value={editIngUnit}
                    onChange={(e) => setEditIngUnit(e.target.value as Unit)}
                  >
                    <option value="pcs">pcs</option>
                    <option value="g">g (grams — shown as Kg)</option>
                    <option value="ml">ml (shown as L)</option>
                  </select>
                </label>
                <label className="field">
                  <span>Category</span>
                  <select
                    className="input"
                    value={editIngCategory}
                    onChange={(e) =>
                      setEditIngCategory(
                        e.target.value as Ingredient['category']
                      )
                    }
                  >
                    <option value="Frozen">Frozen</option>
                    <option value="Bakery">Bakery</option>
                    <option value="Dairy">Dairy</option>
                    <option value="Sauces">Sauces</option>
                    <option value="Veggies">Veggies</option>
                    <option value="Groceries">Groceries</option>
                    <option value="Beverages">Beverages</option>
                    <option value="Packaging">Packaging</option>
                  </select>
                </label>
              </div>
              <div className="grid-2">
                <label className="field">
                  <span>Cost per {getDisplayUnit(editIngUnit)} (₹)</span>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    className="input"
                    value={editIngCost}
                    onChange={(e) => setEditIngCost(e.target.value)}
                  />
                </label>
                <label className="field">
                  <span>Reorder Level ({getDisplayUnit(editIngUnit)})</span>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    className="input"
                    value={editIngReorder}
                    onChange={(e) => setEditIngReorder(e.target.value)}
                  />
                </label>
              </div>
            </div>
            <div className="modal-actions">
              <button
                className="btn btn-ghost"
                onClick={() => setEditingIng(null)}
              >
                Cancel
              </button>
              <button
                className="btn btn-primary"
                onClick={handleSaveEditIng}
              >
                Save Ingredient
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
