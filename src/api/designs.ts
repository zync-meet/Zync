import { apiRequest } from '@/lib/api-request';

export interface Design {
  id: string;
  title: string;
  link: string;
  image: string;
  source: string;
}

export interface DesignPage {
  items: Design[];
  more: boolean;
  total: number;
  /** The sites that the designs come from. */
  sites: string[];
}

export const fetchDesigns = (text: string, site: string, page: number) =>
  apiRequest<DesignPage>(`/api/inspiration?${new URLSearchParams({ q: text, site, page: String(page) })}`);
