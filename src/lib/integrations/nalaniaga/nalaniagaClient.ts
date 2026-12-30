import { createGenericRestClient } from "../commerce/genericRestClient";
import type {
  CheckShippingParams,
  CommerceConnectorClient,
  CommerceConnectorResult,
  ProductDetailParams,
  SearchProductsParams,
  ValidateDiscountParams,
} from "../commerce/types";
import {
  type NalaniagaConnectorConfig,
  validateNalaniagaBaseUrl,
} from "./connectorStore";

export { validateNalaniagaBaseUrl };

export type NalaniagaResult<T> = CommerceConnectorResult<T>;
export type NalaniagaClient = CommerceConnectorClient;
export type {
  CheckShippingParams,
  ProductDetailParams,
  SearchProductsParams,
  ValidateDiscountParams,
};

export interface CreateNalaniagaClientOptions {
  apiKey?: string;
}

/**
 * Creates a NalaNiaga commerce client that delegates to the open-standard
 * `/api/v1/commerce/*` REST client using `Authorization: Bearer <apiKey>`.
 */
export function createNalaniagaClient(
  config: NalaniagaConnectorConfig,
  options: CreateNalaniagaClientOptions = {},
): NalaniagaClient {
  const apiKey = (
    options.apiKey ||
    process.env.NALANIAGA_API_KEY ||
    ""
  ).trim();

  return createGenericRestClient({
    provider: "nalaniaga",
    apiBaseUrl: config.apiBaseUrl,
    apiKey,
    cacheScope: config.storeId || config.storeSlug,
  });
}
