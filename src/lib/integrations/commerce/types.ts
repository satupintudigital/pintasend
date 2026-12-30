export type CommerceConnectorProvider = "nalaniaga" | "generic_rest";

export type CommerceConnectorResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: string; statusCode?: number };

export interface SearchProductsParams {
  query?: string;
  category?: string;
  subcategory?: string;
  minPrice?: number;
  maxPrice?: number;
  onSale?: boolean;
  sort?: string;
  limit?: number;
}

export interface ProductDetailParams {
  slug?: string;
  productId?: string;
}

export interface CheckShippingParams {
  cityQuery?: string;
  city?: string;
  cityCode?: string;
  districtCode?: string;
  items?: Array<{ productId?: string; variantId?: string; quantity: number }>;
}

export interface ValidateDiscountParams {
  code: string;
  subtotal: number;
  items?: Array<{ productId?: string; variantId?: string; quantity: number }>;
}

export interface CommerceConnectorClient {
  listCategories<T = unknown>(): Promise<CommerceConnectorResult<T>>;
  searchProducts<T = unknown>(
    params?: SearchProductsParams,
  ): Promise<CommerceConnectorResult<T>>;
  getProductDetail<T = unknown>(
    params: ProductDetailParams,
  ): Promise<CommerceConnectorResult<T>>;
  checkShipping<T = unknown>(
    params: CheckShippingParams,
  ): Promise<CommerceConnectorResult<T>>;
  validateDiscount<T = unknown>(
    params: ValidateDiscountParams,
  ): Promise<CommerceConnectorResult<T>>;
}

export interface CommerceConnectorConfig {
  storeId?: string;
  storeSlug?: string;
  storefrontBaseUrl?: string;
  apiBaseUrl: string;
  apiKeyCipher?: string;
  apiKeyPrefix?: string;
  attachToPersonaKeys?: string[];
}

export interface CommerceConnectorRecord {
  provider: CommerceConnectorProvider;
  isEnabled: boolean;
  config: CommerceConnectorConfig;
}

export interface CommerceConnectorPublicSummary {
  provider: CommerceConnectorProvider;
  isEnabled: boolean;
  storeId?: string;
  storeSlug?: string;
  storefrontBaseUrl?: string;
  apiBaseUrl: string;
  apiKeyPrefix?: string;
  hasApiKey: boolean;
  attachToPersonaKeys: string[];
}
