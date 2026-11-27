import { NextResponse } from 'next/server';

/**
 * Standardized API error response format.
 * Use in catch blocks: `return apiError(error, 'Context message');`
 */
export function apiError(
    error: unknown,
    context: string,
    status = 500,
): NextResponse {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`[API] ${context}:`, message);

    return NextResponse.json(
        { error: `${context}: ${message}` },
        { status },
    );
}

/**
 * Standardized API success response.
 */
export function apiSuccess<T>(data: T, status = 200): NextResponse {
    return NextResponse.json(data, { status });
}
