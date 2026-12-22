import { useEffect, useMemo } from "react";
import { useGetCurrencies, useGetSettings } from "@workspace/api-client-react";

export interface CurrencyItem {
  id?: number;
  name?: string;
  symbol?: string;
  code?: string;
  fraction?: string | null;
  type?: "local" | "foreign" | string;
  exchange_rate?: number;
  active?: number | boolean;
}

const KNOWN_ALIAS_TO_CODE: Record<string, string> = {
  "YER": "YER",
  "ر.ي": "YER",
  "ريال يمني": "YER",
  "ريال يمني قديم": "YER",
  "SAR": "SAR",
  "ر.س": "SAR",
  "ريال سعودي": "SAR",
  "USD": "USD",
  "$": "USD",
  "دولار": "USD",
  "دولار أمريكي": "USD",
  "دولار امريكي": "USD",
  "EUR": "EUR",
  "€": "EUR",
  "يورو": "EUR",
  "AED": "AED",
  "د.إ": "AED",
  "درهم إماراتي": "AED",
  "درهم اماراتي": "AED",
  "OMR": "OMR",
  "ر.ع": "OMR",
  "ريال عماني": "OMR",
  "QAR": "QAR",
  "ر.ق": "QAR",
  "ريال قطري": "QAR",
  "KWD": "KWD",
  "د.ك": "KWD",
  "دينار كويتي": "KWD",
  "BHD": "BHD",
  "د.ب": "BHD",
  "دينار بحريني": "BHD",
  "EGP": "EGP",
  "ج.م": "EGP",
  "جنيه مصري": "EGP",
};

const CODE_TO_AR_SHORT: Record<string, string> = {
  YER: "ر.ي",
  SAR: "ر.س",
  USD: "دولار",
  EUR: "يورو",
  AED: "د.إ",
  OMR: "ر.ع",
  QAR: "ر.ق",
  KWD: "د.ك",
  BHD: "د.ب",
  EGP: "ج.م",
};

const CODE_TO_AR_NAME: Record<string, string> = {
  YER: "ريال يمني",
  SAR: "ريال سعودي",
  USD: "دولار أمريكي",
  EUR: "يورو",
  AED: "درهم إماراتي",
  OMR: "ريال عماني",
  QAR: "ريال قطري",
  KWD: "دينار كويتي",
  BHD: "دينار بحريني",
  EGP: "جنيه مصري",
};

export const DEFAULT_FALLBACK_CURRENCIES: CurrencyItem[] = [
  { id: 1, name: "ريال يمني", symbol: "YER", fraction: "فلس", type: "local", exchange_rate: 1, active: 1 },
  { id: 2, name: "ريال سعودي", symbol: "SAR", fraction: "هللة", type: "foreign", exchange_rate: 140, active: 1 },
  { id: 3, name: "دولار أمريكي", symbol: "USD", fraction: "سنت", type: "foreign", exchange_rate: 530, active: 1 },
];

export function syncSystemSettingsCache(patch: Record<string, any>): void {
  if (typeof window === "undefined" || !patch || typeof patch !== "object") return;
  try {
    const raw = localStorage.getItem("pos_system_settings_v1");
    const existing = raw ? JSON.parse(raw) : {};
    const merged = { ...existing, ...patch };
    localStorage.setItem("pos_system_settings_v1", JSON.stringify(merged));
  } catch {}
}

export function getStoredSystemCurrency(): string {
  if (typeof window !== "undefined") {
    try {
      const raw = localStorage.getItem("pos_system_settings_v1");
      if (raw) {
        const parsed = JSON.parse(raw);
        const cur = String(parsed?.currency || "").trim();
        if (cur && cur !== "null" && cur !== "undefined") {
          return cur;
        }
      }
    } catch {}
  }
  return "YER";
}

export function normalizeCurrencyCode(raw?: string | null, currencies?: CurrencyItem[]): string {
  const fallback = getStoredSystemCurrency();
  const str = String(raw || "").trim();
  if (!str) {
    if (currencies && currencies.length > 0) {
      const local = currencies.find(c => c.type === "local" && (c.active === 1 || c.active === true || c.active === undefined));
      if (local?.symbol) return String(local.symbol).trim().toUpperCase();
    }
    return KNOWN_ALIAS_TO_CODE[fallback] || KNOWN_ALIAS_TO_CODE[fallback.toUpperCase()] || fallback.toUpperCase();
  }

  if (currencies && currencies.length > 0) {
    const lower = str.toLowerCase();
    const matched = currencies.find(c =>
      String(c.symbol || "").trim().toLowerCase() === lower ||
      String(c.code || "").trim().toLowerCase() === lower ||
      String(c.name || "").trim().toLowerCase() === lower
    );
    if (matched) {
      return String(matched.symbol || matched.code || matched.name || str).trim().toUpperCase();
    }
  }

  const direct = KNOWN_ALIAS_TO_CODE[str] || KNOWN_ALIAS_TO_CODE[str.toUpperCase()];
  if (direct) return direct;

  return str.length <= 5 ? str.toUpperCase() : str;
}

export function getCurrencyShortLabel(raw?: string | null, currencies?: CurrencyItem[]): string {
  const code = normalizeCurrencyCode(raw, currencies);
  if (currencies && currencies.length > 0) {
    const matched = currencies.find(c => String(c.symbol || c.code || "").trim().toUpperCase() === code.toUpperCase());
    if (matched?.symbol) return String(matched.symbol).trim();
  }
  return CODE_TO_AR_SHORT[code] ? code : code;
}

export function getCurrencyDisplayName(raw?: string | null, currencies?: CurrencyItem[]): string {
  const code = normalizeCurrencyCode(raw, currencies);
  if (currencies && currencies.length > 0) {
    const matched = currencies.find(c =>
      String(c.symbol || c.code || "").trim().toUpperCase() === code.toUpperCase() ||
      String(c.name || "").trim() === String(raw || "").trim()
    );
    if (matched?.name) return matched.name;
  }
  return CODE_TO_AR_NAME[code] || String(raw || code);
}

export function getCurrencySymbolText(raw?: string | null, currencies?: CurrencyItem[]): string {
  const str = String(raw || "").trim();
  if (!str) {
    const sys = getStoredSystemCurrency();
    return sys;
  }
  const code = normalizeCurrencyCode(str, currencies);
  if (currencies && currencies.length > 0) {
    const matched = currencies.find(c => String(c.symbol || c.code || "").trim().toUpperCase() === code.toUpperCase());
    if (matched?.symbol) return String(matched.symbol).trim();
  }
  return code;
}

export function getExchangeRateForCurrency(raw?: string | null, currencies?: CurrencyItem[]): number {
  const code = normalizeCurrencyCode(raw, currencies);
  if (currencies && currencies.length > 0) {
    const matched = currencies.find(c =>
      String(c.symbol || c.code || "").trim().toUpperCase() === code.toUpperCase() ||
      String(c.name || "").trim() === String(raw || "").trim()
    );
    if (matched && Number(matched.exchange_rate) > 0) {
      return Number(matched.exchange_rate);
    }
    if (matched?.type === "local") return 1;
  }
  return 1;
}

export function useSystemCurrency() {
  const { data: settings } = useGetSettings();
  const { data: rawCurrencies = [] } = useGetCurrencies();

  const currencies = useMemo<CurrencyItem[]>(() => {
    return Array.isArray(rawCurrencies) && rawCurrencies.length > 0
      ? rawCurrencies
      : DEFAULT_FALLBACK_CURRENCIES;
  }, [rawCurrencies]);

  const activeCurrencies = useMemo<CurrencyItem[]>(() => {
    const filtered = currencies.filter(c => c.active === 1 || c.active === true || c.active === undefined);
    return filtered.length > 0 ? filtered : currencies;
  }, [currencies]);

  const localCurrencyObj = useMemo<CurrencyItem | undefined>(() => {
    const fromSetting = String(settings?.currency || "").trim();
    if (fromSetting) {
      const matched = currencies.find(c =>
        String(c.symbol || "").trim().toLowerCase() === fromSetting.toLowerCase() ||
        String(c.name || "").trim().toLowerCase() === fromSetting.toLowerCase()
      );
      if (matched) return matched;
    }
    return activeCurrencies.find(c => c.type === "local") || activeCurrencies[0];
  }, [settings?.currency, currencies, activeCurrencies]);

  const currency = useMemo(() => {
    const fromSetting = String(settings?.currency || "").trim();
    if (fromSetting && fromSetting !== "null" && fromSetting !== "undefined") {
      return localCurrencyObj?.symbol || fromSetting;
    }
    if (localCurrencyObj?.symbol) return localCurrencyObj.symbol;
    return getStoredSystemCurrency();
  }, [settings?.currency, localCurrencyObj]);

  const currencyCode = useMemo(() => normalizeCurrencyCode(currency, currencies), [currency, currencies]);
  const currencyName = useMemo(() => getCurrencyDisplayName(currency, currencies), [currency, currencies]);

  useEffect(() => {
    if (settings && typeof settings === "object" && settings.currency) {
      syncSystemSettingsCache({ currency: localCurrencyObj?.symbol || settings.currency });
    }
  }, [settings, localCurrencyObj]);

  const formatMoney = (amount?: number | string | null, customCurrency?: string | null, decimals = 2) => {
    const num = Number(amount ?? 0);
    const cur = String(customCurrency || currency).trim() || currency;
    return `${(isNaN(num) ? 0 : num).toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals })} ${cur}`;
  };

  return {
    currency,
    currencyCode,
    currencyName,
    currencies,
    activeCurrencies,
    localCurrencyObj,
    settings,
    formatMoney,
    normalizeCurrencyCode: (raw?: string | null) => normalizeCurrencyCode(raw, currencies),
    getCurrencyDisplayName: (raw?: string | null) => getCurrencyDisplayName(raw, currencies),
    getExchangeRate: (raw?: string | null) => getExchangeRateForCurrency(raw, currencies),
  };
}
