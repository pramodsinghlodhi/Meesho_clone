import { useState, useMemo } from 'react';
import { ChevronDown, ChevronUp, Search, X, ShieldCheck } from 'lucide-react';

const FILTER_CATEGORIES = [
  'Women Tshirts',
  'Women Tops and Tunics',
  'Sarees',
  'Kurtis',
  'Analog Watches',
  'Appliance Covers',
  'Bedsheets',
  'Blouses',
  'Caps & Hats',
  'Dresses',
  'Earrings & Studs',
  'Fridge Covers',
  'Hair Oil',
  'Lipsticks',
  'Perfumes',
  'Handbags',
  'Footwear',
  'Audio & Earbuds',
];

const GENDER_OPTIONS = ['Boys', 'Girls', 'Men', 'Women'];

const COLOR_OPTIONS = [
  { name: 'Black', hex: '#1a1618' },
  { name: 'White', hex: '#ffffff', border: true },
  { name: 'Red', hex: '#d1263c' },
  { name: 'Blue', hex: '#2856c9' },
  { name: 'Pink', hex: '#d93870' },
  { name: 'Green', hex: '#0b6e4f' },
  { name: 'Yellow', hex: '#d69e1e' },
];

const APPAREL_SIZES = ['S', 'M', 'L', 'XL', 'XXL', 'Free Size'];
const FOOTWEAR_SIZES = ['IND-6', 'IND-7', 'IND-8', 'IND-9', 'IND-10'];
const PRICE_RANGES = [
  { label: 'Under ₹299', max: 299 },
  { label: '₹300 - ₹499', min: 300, max: 499 },
  { label: '₹500 - ₹999', min: 500, max: 999 },
  { label: '₹1,000 & Above', min: 1000 },
];
const RATING_OPTIONS = [
  { label: '4.0 & Above', min: 4.0 },
  { label: '3.5 & Above', min: 3.5 },
  { label: '3.0 & Above', min: 3.0 },
];
const DISCOUNT_OPTIONS = [
  { label: '10% and above', min: 10 },
  { label: '20% and above', min: 20 },
  { label: '30% and above', min: 30 },
  { label: '50% and above', min: 50 },
];

function FilterAccordion({ title, isOpen, onToggle, children }) {
  return (
    <div className="py-4 border-b border-[#e6dfd8]">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={isOpen}
        className="w-full flex items-center justify-between text-xs font-bold uppercase tracking-[0.06em] text-[#1a1618] cursor-pointer hover:text-[#b90041] transition-colors"
      >
        <span>{title}</span>
        {isOpen ? (
          <ChevronUp className="w-4 h-4 text-[#73686d]" strokeWidth={2} />
        ) : (
          <ChevronDown className="w-4 h-4 text-[#73686d]" strokeWidth={2} />
        )}
      </button>
      {isOpen && <div className="pt-3">{children}</div>}
    </div>
  );
}

export default function ProductFilterSidebar({
  filters,
  onFilterChange,
  onClearAll,
  totalCount = 0,
  isOpen = false,
  onClose,
}) {
  const [catSearch, setCatSearch] = useState('');
  const [showAllCats, setShowAllCats] = useState(false);
  const [expandedSections, setExpandedSections] = useState({
    category: true,
    gender: true,
    price: true,
    rating: false,
    color: false,
    size: false,
    discount: false,
  });

  const toggleSection = (key) => {
    setExpandedSections((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const filteredCategories = useMemo(() => {
    let list = FILTER_CATEGORIES;
    if (catSearch.trim()) {
      list = list.filter((c) => c.toLowerCase().includes(catSearch.toLowerCase().trim()));
    }
    return showAllCats ? list : list.slice(0, 8);
  }, [catSearch, showAllCats]);

  const activeFiltersCount = useMemo(() => {
    let count = 0;
    if (filters.categories?.length) count += filters.categories.length;
    if (filters.gender) count += 1;
    if (filters.priceRange) count += 1;
    if (filters.minRating) count += 1;
    if (filters.colors?.length) count += filters.colors.length;
    if (filters.fabrics?.length) count += filters.fabrics.length;
    if (filters.sizes?.length) count += filters.sizes.length;
    if (filters.minDiscount) count += 1;
    if (filters.mallOnly) count += 1;
    return count;
  }, [filters]);

  const content = (
    <div className="bg-white border border-[#e6dfd8] rounded-xl px-4 py-1 text-[#1a1618] text-xs">
      {/* Header */}
      <div className="flex items-center justify-between py-4 border-b border-[#e6dfd8]">
        <div>
          <h3 className="font-headline font-bold text-sm tracking-tight text-[#1a1618] flex items-center gap-2">
            <span>Filters</span>
            {activeFiltersCount > 0 && (
              <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-[#b90041] text-white text-[10px] font-bold inline-flex items-center justify-center tabular-nums">
                {activeFiltersCount}
              </span>
            )}
          </h3>
          <p className="text-[11px] text-[#73686d] mt-0.5 tabular-nums">
            {totalCount.toLocaleString()} items shown
          </p>
        </div>
        {activeFiltersCount > 0 && (
          <button
            type="button"
            onClick={onClearAll}
            className="text-[#b90041] hover:underline font-semibold text-xs cursor-pointer"
          >
            Clear all
          </button>
        )}
      </div>

      {/* 1. Category */}
      <FilterAccordion
        title="Category"
        isOpen={expandedSections.category}
        onToggle={() => toggleSection('category')}
      >
        <div className="space-y-2.5">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[#73686d] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={catSearch}
              onChange={(e) => setCatSearch(e.target.value)}
              placeholder="Find category"
              className="w-full bg-[#faf8f5] border border-[#e6dfd8] rounded-lg pl-8 pr-2.5 py-1.5 text-xs text-[#1a1618] placeholder:text-[#73686d] focus:outline-none focus:border-[#b90041] focus:bg-white transition-colors"
            />
          </div>

          <div className="space-y-1.5 max-h-52 overflow-y-auto pr-1">
            {filteredCategories.map((cat) => {
              const isChecked = filters.categories?.includes(cat);
              return (
                <label
                  key={cat}
                  className="flex items-center gap-2.5 cursor-pointer py-0.5 group"
                >
                  <input
                    type="checkbox"
                    checked={Boolean(isChecked)}
                    onChange={() => {
                      const next = isChecked
                        ? filters.categories.filter((c) => c !== cat)
                        : [...(filters.categories || []), cat];
                      onFilterChange('categories', next);
                    }}
                    className="w-3.5 h-3.5 rounded border-[#cfc5bc] accent-[#b90041] cursor-pointer"
                  />
                  <span
                    className={`text-xs truncate transition-colors ${
                      isChecked
                        ? 'font-semibold text-[#b90041]'
                        : 'text-[#5e5559] group-hover:text-[#1a1618]'
                    }`}
                  >
                    {cat}
                  </span>
                </label>
              );
            })}
          </div>

          {FILTER_CATEGORIES.length > 8 && !catSearch && (
            <button
              type="button"
              onClick={() => setShowAllCats(!showAllCats)}
              className="text-[#b90041] hover:underline text-[11px] font-semibold cursor-pointer pt-0.5"
            >
              {showAllCats ? 'Show fewer categories' : `Show all ${FILTER_CATEGORIES.length} categories`}
            </button>
          )}
        </div>
      </FilterAccordion>

      {/* 2. Gender */}
      <FilterAccordion
        title="Gender"
        isOpen={expandedSections.gender}
        onToggle={() => toggleSection('gender')}
      >
        <div className="grid grid-cols-2 gap-1.5">
          {GENDER_OPTIONS.map((g) => {
            const isActive = filters.gender === g;
            return (
              <button
                key={g}
                type="button"
                onClick={() => onFilterChange('gender', isActive ? null : g)}
                className={`py-1.5 px-3 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                  isActive
                    ? 'border-[#b90041] bg-[#fdf1f5] text-[#b90041]'
                    : 'border-[#e6dfd8] bg-[#faf8f5] text-[#5e5559] hover:border-[#cfc5bc] hover:text-[#1a1618]'
                }`}
              >
                {g}
              </button>
            );
          })}
        </div>
      </FilterAccordion>

      {/* 3. Price Range */}
      <FilterAccordion
        title="Price"
        isOpen={expandedSections.price}
        onToggle={() => toggleSection('price')}
      >
        <div className="space-y-1.5">
          {PRICE_RANGES.map((r) => {
            const isChecked = filters.priceRange?.label === r.label;
            return (
              <label
                key={r.label}
                className="flex items-center gap-2.5 cursor-pointer py-0.5 group"
              >
                <input
                  type="radio"
                  name="priceRange"
                  checked={Boolean(isChecked)}
                  onChange={() => onFilterChange('priceRange', isChecked ? null : r)}
                  className="w-3.5 h-3.5 accent-[#b90041] cursor-pointer"
                />
                <span
                  className={`text-xs tabular-nums ${
                    isChecked
                      ? 'font-semibold text-[#b90041]'
                      : 'text-[#5e5559] group-hover:text-[#1a1618]'
                  }`}
                >
                  {r.label}
                </span>
              </label>
            );
          })}
        </div>
      </FilterAccordion>

      {/* 4. Rating */}
      <FilterAccordion
        title="Rating"
        isOpen={expandedSections.rating}
        onToggle={() => toggleSection('rating')}
      >
        <div className="space-y-1.5">
          {RATING_OPTIONS.map((opt) => {
            const isChecked = filters.minRating === opt.min;
            return (
              <label
                key={opt.label}
                className="flex items-center gap-2.5 cursor-pointer py-0.5 group"
              >
                <input
                  type="radio"
                  name="ratingFilter"
                  checked={Boolean(isChecked)}
                  onChange={() => onFilterChange('minRating', isChecked ? null : opt.min)}
                  className="w-3.5 h-3.5 accent-[#b90041] cursor-pointer"
                />
                <span
                  className={`text-xs tabular-nums flex items-center gap-1 ${
                    isChecked
                      ? 'font-semibold text-[#0b6e4f]'
                      : 'text-[#5e5559] group-hover:text-[#1a1618]'
                  }`}
                >
                  <span className="text-[#0b6e4f]" aria-hidden="true">★</span>
                  <span>{opt.label}</span>
                </span>
              </label>
            );
          })}
        </div>
      </FilterAccordion>

      {/* 5. Color */}
      <FilterAccordion
        title="Color"
        isOpen={expandedSections.color}
        onToggle={() => toggleSection('color')}
      >
        <div className="flex flex-wrap gap-1.5">
          {COLOR_OPTIONS.map((col) => {
            const isSelected = filters.colors?.includes(col.name);
            return (
              <button
                key={col.name}
                type="button"
                onClick={() => {
                  const next = isSelected
                    ? filters.colors.filter((c) => c !== col.name)
                    : [...(filters.colors || []), col.name];
                  onFilterChange('colors', next);
                }}
                className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-medium transition-colors cursor-pointer ${
                  isSelected
                    ? 'border-[#b90041] bg-[#fdf1f5] text-[#b90041] font-semibold'
                    : 'border-[#e6dfd8] bg-white text-[#5e5559] hover:border-[#cfc5bc]'
                }`}
              >
                <span
                  className={`w-2.5 h-2.5 rounded-full ${col.border ? 'border border-[#cfc5bc]' : ''}`}
                  style={{ backgroundColor: col.hex }}
                />
                <span>{col.name}</span>
              </button>
            );
          })}
        </div>
      </FilterAccordion>

      {/* 6. Size */}
      <FilterAccordion
        title="Size"
        isOpen={expandedSections.size}
        onToggle={() => toggleSection('size')}
      >
        <div className="space-y-3">
          {(!filters.categories?.length || filters.categories.some((c) => c.toLowerCase() === 'footwear')) && (
            <div>
              <span className="text-[10px] font-bold text-[#73686d] uppercase tracking-wider block mb-1.5">
                Footwear (UK / IND)
              </span>
              <div className="flex flex-wrap gap-1.5">
                {FOOTWEAR_SIZES.map((sz) => {
                  const isSelected = filters.sizes?.includes(sz);
                  return (
                    <button
                      key={sz}
                      type="button"
                      onClick={() => {
                        const next = isSelected
                          ? filters.sizes.filter((s) => s !== sz)
                          : [...(filters.sizes || []), sz];
                        onFilterChange('sizes', next);
                      }}
                      className={`px-2.5 h-8 rounded-lg border text-[11px] font-semibold tabular-nums flex items-center justify-center transition-colors cursor-pointer ${
                        isSelected
                          ? 'border-[#1a1618] bg-[#1a1618] text-white'
                          : 'border-[#e6dfd8] bg-white text-[#5e5559] hover:border-[#cfc5bc]'
                      }`}
                    >
                      {sz}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {(!filters.categories?.length || !filters.categories.every((c) => c.toLowerCase() === 'footwear')) && (
            <div>
              <span className="text-[10px] font-bold text-[#73686d] uppercase tracking-wider block mb-1.5">
                Apparel
              </span>
              <div className="flex flex-wrap gap-1.5">
                {APPAREL_SIZES.map((sz) => {
                  const isSelected = filters.sizes?.includes(sz);
                  return (
                    <button
                      key={sz}
                      type="button"
                      onClick={() => {
                        const next = isSelected
                          ? filters.sizes.filter((s) => s !== sz)
                          : [...(filters.sizes || []), sz];
                        onFilterChange('sizes', next);
                      }}
                      className={`min-w-[40px] px-2.5 h-8 rounded-lg border text-[11px] font-semibold flex items-center justify-center transition-colors cursor-pointer ${
                        isSelected
                          ? 'border-[#1a1618] bg-[#1a1618] text-white'
                          : 'border-[#e6dfd8] bg-white text-[#5e5559] hover:border-[#cfc5bc]'
                      }`}
                    >
                      {sz}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </FilterAccordion>

      {/* 7. Discount */}
      <FilterAccordion
        title="Discount"
        isOpen={expandedSections.discount}
        onToggle={() => toggleSection('discount')}
      >
        <div className="space-y-1.5">
          {DISCOUNT_OPTIONS.map((disc) => {
            const isChecked = filters.minDiscount === disc.min;
            return (
              <label
                key={disc.label}
                className="flex items-center gap-2.5 cursor-pointer py-0.5 group"
              >
                <input
                  type="radio"
                  name="discountFilter"
                  checked={Boolean(isChecked)}
                  onChange={() => onFilterChange('minDiscount', isChecked ? null : disc.min)}
                  className="w-3.5 h-3.5 accent-[#b90041] cursor-pointer"
                />
                <span
                  className={`text-xs ${
                    isChecked
                      ? 'font-semibold text-[#b90041]'
                      : 'text-[#5e5559] group-hover:text-[#1a1618]'
                  }`}
                >
                  {disc.label}
                </span>
              </label>
            );
          })}
        </div>
      </FilterAccordion>

      {/* 8. Verified Mall Toggle */}
      <div className="py-4">
        <label className="flex items-center justify-between gap-2 p-2.5 rounded-lg border border-[#e6dfd8] bg-[#faf8f5] hover:border-[#cfc5bc] transition-colors cursor-pointer">
          <span className="flex items-center gap-2 text-xs font-semibold text-[#1a1618]">
            <ShieldCheck className="w-4 h-4 text-[#0b6e4f] shrink-0" strokeWidth={2} />
            <span>Verified Mall Only</span>
          </span>
          <input
            type="checkbox"
            checked={Boolean(filters.mallOnly)}
            onChange={(e) => onFilterChange('mallOnly', e.target.checked)}
            className="w-4 h-4 rounded border-[#cfc5bc] accent-[#0b6e4f] cursor-pointer"
          />
        </label>
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden md:block w-60 lg:w-64 shrink-0 md:sticky md:top-24">
        {content}
      </aside>

      {/* Mobile Slide-Over Drawer */}
      {isOpen && (
        <div className="fixed inset-0 z-50 md:hidden flex" role="dialog" aria-modal="true" aria-label="Product filters">
          <div
            onClick={onClose}
            className="fixed inset-0 bg-[#1a1518]/55 backdrop-blur-[2px]"
          />
          <div className="relative w-[84%] max-w-xs bg-[#faf8f5] h-full flex flex-col z-10 shadow-2xl">
            <div className="flex items-center justify-between px-4 py-3.5 bg-white border-b border-[#e6dfd8]">
              <span className="font-headline font-bold text-base text-[#1a1618]">Filters</span>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close filters"
                className="w-8 h-8 rounded-full bg-[#f3efe9] hover:bg-[#e6dfd8] flex items-center justify-center text-[#1a1618] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-3 overflow-y-auto flex-1">{content}</div>
            <div className="p-3 bg-white border-t border-[#e6dfd8]">
              <button
                type="button"
                onClick={onClose}
                className="w-full py-2.5 rounded-xl bg-[#b90041] hover:bg-[#940034] text-white text-xs font-bold tracking-wide cursor-pointer"
              >
                Show {totalCount.toLocaleString()} Products
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
