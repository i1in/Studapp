import { createApi, fetchBaseQuery } from '@reduxjs/toolkit/query/react';
import type { RootState } from '../../store/store';
import type {
    BaseQueryFn,
    FetchArgs,
    FetchBaseQueryError,
} from '@reduxjs/toolkit/query';
import { Mutex } from 'async-mutex';
import { setToken, logout } from './auth/authSlice';

const baseQuery = fetchBaseQuery({
    baseUrl: '/api',
    credentials: 'include',
    prepareHeaders: (headers, { getState }) => {
        const token = (getState() as RootState).auth.token;
        if (token) {
            headers.set('Authorization', `Bearer ${token}`);
        }
        return headers;
    },
});

const mutex = new Mutex();

async function doRefresh(
    api: Parameters<BaseQueryFn>[1],
    extraOptions: Parameters<BaseQueryFn>[2]
) {
    if (mutex.isLocked()) {
        await mutex.waitForUnlock();
        return true;
    }

    const release = await mutex.acquire();

    try {
        const res = await baseQuery({
            url: '/refresh',
            method: 'POST',
        }, api, extraOptions);


        if (res.data) {
            api.dispatch(setToken((res.data as { token: string }).token));
            return true;
        }

        if (res.error?.status === 401) api.dispatch(logout());

        return false;
    } finally {
        release();
    }
}

const baseQueryWithReauth: BaseQueryFn<
    string | FetchArgs,
    unknown,
    FetchBaseQueryError
> = async (args, api, extraOptions) => {
    await mutex.waitForUnlock();

    const url = typeof args === 'string' ? args : args.url;
    const skipReauth = url === '/refresh' || url === '/login'

    if (!skipReauth && isExpiring((api.getState() as RootState).auth.token)) {
        await doRefresh(api, extraOptions);
    }

    let result = await baseQuery(args, api, extraOptions);

    if (result.error?.status === 401 && !skipReauth) {
        if (await doRefresh(api, extraOptions)) {
            result = await baseQuery(args, api, extraOptions);
        }
    }

    return result;
};

function isExpiring(token: string | null, skewSec = 30): boolean {
    if (!token) return false;

    try {
        const payload = JSON.parse(
            atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))
        )

        return payload.exp * 1000 - Date.now() < skewSec * 1000;
    } catch {
        return false;
    }
}

export const api = createApi({
    reducerPath: 'api',
    baseQuery: baseQueryWithReauth,
    tagTypes: ['Post', 'User', 'Like', 'Comment', 'Chat'],
    endpoints: () => ({}),
    keepUnusedDataFor: 120,
    refetchOnMountOrArgChange: 1,
});
