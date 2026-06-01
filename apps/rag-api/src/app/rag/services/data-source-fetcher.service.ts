import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import axios from 'axios';
import { DataSource } from '../../database/schemas/template.schema';

export interface FetchedSource {
  label: string;
  items: unknown[];
}

function extractByPath(data: unknown, path: string): unknown {
  if (!path) return data;
  return path.split('.').reduce<unknown>((acc, key) => {
    if (acc !== null && typeof acc === 'object' && key in (acc as Record<string, unknown>)) {
      return (acc as Record<string, unknown>)[key];
    }
    return undefined;
  }, data);
}

@Injectable()
export class DataSourceFetcherService {
  private readonly logger = new Logger(DataSourceFetcherService.name);
  private readonly apiBaseUrl: string;

  constructor(private readonly configService: ConfigService) {
    this.apiBaseUrl =
      this.configService.get<string>('API_BASE_URL') ?? 'http://localhost:3000';
  }

  async fetchAll(
    dataSources: DataSource[],
    jwt: string,
  ): Promise<FetchedSource[]> {
    const results = await Promise.allSettled(
      dataSources.map((source) => this.fetchOne(source, jwt)),
    );

    return results.map((result, i) => {
      const source = dataSources[i];
      if (result.status === 'fulfilled') {
        return result.value;
      }
      this.logger.warn(
        `Data source "${source.label}" failed: ${String(result.reason)}`,
      );
      return { label: source.label, items: [] };
    });
  }

  private async fetchOne(
    source: DataSource,
    jwt: string,
  ): Promise<FetchedSource> {
    const resolvedUrl = `${this.apiBaseUrl}${source.endpoint}`;

    // SSRF protection: ensure resolved URL starts with configured API_BASE_URL
    if (!resolvedUrl.startsWith(this.apiBaseUrl)) {
      throw new Error(
        `SSRF protection: endpoint "${source.endpoint}" resolves outside API_BASE_URL`,
      );
    }

    const headers: Record<string, string> = {
      Authorization: `Bearer ${jwt}`,
      'Content-Type': 'application/json',
    };

    let responseData: unknown;

    if (source.method === 'POST') {
      const response = await axios.post(
        resolvedUrl,
        source.bodyTemplate ?? {},
        { headers, params: source.queryParams },
      );
      responseData = response.data;
    } else {
      const response = await axios.get(resolvedUrl, {
        headers,
        params: source.queryParams,
      });
      responseData = response.data;
    }

    const extracted = source.responseJsonPath
      ? extractByPath(responseData, source.responseJsonPath)
      : responseData;

    const items = Array.isArray(extracted) ? extracted : [extracted];
    const maxResults = source.maxResults ?? 10;

    return { label: source.label, items: items.slice(0, maxResults) };
  }
}
