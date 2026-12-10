import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache, type ReactNode } from "react";

type Props = { params: Promise<{ id: string }> };
const unavailable: Metadata = {
  title: "커뮤니티 게시글",
  alternates: null,
  robots: { index: false, follow: false },
};

// Read only what the existing anonymous SELECT policy makes public.
// null means no public row; undefined means the lookup could not be verified.
const getPublicPost = cache(async (id: string): Promise<{ title: string } | null | undefined> => {
  if (!/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(id)) return null;

  const base = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!base || !key) return undefined;

  try {
    const url = new URL("/rest/v1/tortoise_posts", base);
    url.search = new URLSearchParams({ id: "eq." + id, select: "title,author_id", limit: "1" }).toString();
    const response = await fetch(url, { headers: { apikey: key }, cache: "no-store", signal: AbortSignal.timeout(3000) });
    if (!response.ok) return undefined;

    const [post] = await response.json();
    if (!post) return null;
    if (!post.author_id || typeof post.title !== "string" || !post.title.trim()) return undefined;
    return { title: post.title.trim() };
  } catch {
    return undefined;
  }
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const post = await getPublicPost(id);
  if (!post) return unavailable;

  const { title } = post;
  const path = "/community/" + id.toLowerCase();
  const description = "거북이처럼 커뮤니티에서 이야기를 읽고 의견을 나누세요.";
  return {
    title, description, alternates: { canonical: path },
    openGraph: { type: "article", locale: "ko_KR", siteName: "거북이처럼 | LIKE TURTLE", title, description, url: path, images: ["/tortoise-hero.png"] },
    twitter: { card: "summary_large_image", title, description, images: ["/tortoise-hero.png"] },
  };
}

export default async function PostLayout({ children, params }: Props & { children: ReactNode }) {
  const { id } = await params;
  if ((await getPublicPost(id)) === null) notFound();
  return children;
}
