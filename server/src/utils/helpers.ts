/**
 * Generate a slug from a string
 */
export const generateSlug = (text: string): string => {
  return text
    .toLowerCase()
    .replace(/[^\w\s-]/g, '')
    .replace(/[\s_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
};

/**
 * Validate email format
 */
export const isValidEmail = (email: string): boolean => {
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  return emailRegex.test(email);
};

/**
 * Sanitize user input
 */
export const sanitizeInput = (input: string): string => {
  return input.trim().replace(/<[^>]*>/g, '');
};

/**
 * Parse pagination parameters
 */
export const parsePagination = (
  limit?: string | number,
  offset?: string | number
): { limit: number; offset: number } => {
  const parsedLimit = Math.min(Math.max(Number(limit) || 20, 1), 100);
  const parsedOffset = Math.max(Number(offset) || 0, 0);

  return { limit: parsedLimit, offset: parsedOffset };
};

/**
 * Format error response
 */
export const formatError = (message: string, code?: string) => {
  return {
    error: {
      message,
      code,
    },
  };
};
