import { useEffect, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";

export const POST_IMAGE_BUCKET = "tortoise-post-images";
export const POST_IMAGE_URL_TTL_SECONDS = 60;

export async function createPostImageUrlMap(
  supabase: SupabaseClient,
  paths: string[],
): Promise<Record<string, string>> {
  const uniquePaths = [...new Set(paths)].filter(
    (path) => path.length > 0 && !path.startsWith("/") && !path.includes(".."),
  );

  if (!uniquePaths.length) return {};

  const { data, error } = await supabase.storage
    .from(POST_IMAGE_BUCKET)
    .createSignedUrls(uniquePaths, POST_IMAGE_URL_TTL_SECONDS);

  if (error) throw error;

  return Object.fromEntries(
    (data ?? [])
      .filter((item) => item.path && item.signedUrl)
      .map((item) => [item.path!, item.signedUrl!]),
  );
}

export function usePostImageUrls(
  supabase: SupabaseClient | null,
  paths: string[],
): Record<string, string> {
  const pathKey = [...new Set(paths)].join("\n");
  const [urls, setUrls] = useState<Record<string, string>>({});

  useEffect(() => {
    let active = true;
    const requestedPaths = pathKey ? pathKey.split("\n") : [];

    if (!supabase || !requestedPaths.length) {
      setUrls({});
      return;
    }

    const refresh = async () => {
      try {
        const next = await createPostImageUrlMap(supabase, requestedPaths);
        if (active) setUrls(next);
      } catch {
        if (active) setUrls({});
        console.error("게시글 사진 주소를 갱신하지 못했습니다.");
      }
    };

    void refresh();
    const timer = window.setInterval(() => void refresh(), 45_000);

    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [pathKey, supabase]);

  return urls;
}
