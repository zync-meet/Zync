import { useQuery, keepPreviousData } from "@tanstack/react-query";
import { API_BASE_URL } from "@/lib/utils";
import { auth } from "@/lib/firebase";

export interface GitHubStats {
    login: string;
    name: string;
    avatar_url: string;
    bio: string;
    public_repos: number;
    followers: number;
    following: number;
    html_url: string;
    created_at: string;
    connected?: boolean;
}

export interface GitHubEvent {
    id: string;
    type: string;
    repo: string;
    created_at: string;
    actor?: {
        login?: string;
        avatar_url?: string;
        html_url?: string;
    } | null;
    payload: {
        action?: string;
        ref?: string;
        commits?: { sha: string; message: string }[];
    };
}

export interface Contribution {
    date: string;
    count: number;
}

const fetchWithAuth = async (url: string) => {
    const user = auth.currentUser;
    if (!user) {throw new Error("User not authenticated");}
    
    const token = await user.getIdToken();
    const res = await fetch(url, {
        headers: {
            'Authorization': `Bearer ${token}`,
            'Content-Type': 'application/json'
        }
    });
    
    if (!res.ok) {
        throw new Error(`Failed to fetch: ${res.statusText}`);
    }
    
    return res.json();
};

export const useGitHubStats = (enabled: boolean) => {
    return useQuery<GitHubStats>({
        queryKey: ['github', 'stats'],
        queryFn: () => fetchWithAuth(`${API_BASE_URL}/api/github/stats`),
        enabled,
    });
};

// Users without a connected GitHub account get an error object back, not an array;
// normalise so callers' .filter/.map can't take the whole dashboard down.
const asArray = <T,>(data: unknown): T[] => (Array.isArray(data) ? (data as T[]) : []);

export const useGitHubEvents = (enabled: boolean) => {
    return useQuery<GitHubEvent[]>({
        queryKey: ['github', 'events'],
        queryFn: async () => asArray<GitHubEvent>(await fetchWithAuth(`${API_BASE_URL}/api/github/events`)),
        enabled,
    });
};

export const useGitHubContributions = (year: number, enabled: boolean) => {
    return useQuery<Contribution[]>({
        queryKey: ['github', 'contributions', year],
        queryFn: async () => asArray<Contribution>(await fetchWithAuth(`${API_BASE_URL}/api/github/contributions?year=${year}`)),
        enabled,
        placeholderData: keepPreviousData,
    });
};
