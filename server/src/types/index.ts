export interface Coach {
  id: string;
  name: string;
  description?: string;
  avatar_url?: string;
  category?: string;
  tags?: string[];
  abilities?: string[];
  system_prompt?: string;
  is_public: boolean;
  creator_id: string;
  created_at: string;
  updated_at: string;
}

export interface Profile {
  id: string;
  name?: string;
  email?: string;
  avatar_url?: string;
  bio?: string;
  created_at: string;
  updated_at: string;
}

export interface UserFavoriteCoach {
  id: string;
  user_id: string;
  coach_id: string;
  created_at: string;
}

export interface ApiResponse<T> {
  data?: T;
  error?: {
    message: string;
    code?: string;
  };
}

export interface PaginatedResponse<T> {
  data: T[];
  count: number;
  limit: number;
  offset: number;
}
