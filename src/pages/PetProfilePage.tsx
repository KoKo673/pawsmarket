import { Cake, Heart, Loader2, MapPin, PawPrint, Plus, Share2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'

import { FollowButton } from '@/components/social/FollowButton'
import { CreateMomentDialog } from '@/components/social/CreateMomentDialog'
import { MomentCard, EmptyFeed } from '@/components/social/MomentsFeed'
import { StoryBar } from '@/components/social/StoryBar'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { faDate, faDigits } from '@/lib/fa'
import { mediaUrl, socialApi } from '@/lib/social-api'
import { useAuthStore } from '@/store/auth.store'

const SPECIES_FA: Record<string, string> = {
  dog: 'سگ', cat: 'گربه', rabbit: 'خرگوش', bird: 'پرنده',
  fish: 'ماهی', small: 'حیوان کوچک', other: 'سایر',
}

/** پروفایل حیوان — هدر + گالری + لحظات (سبک شبکه‌های اجتماعی). */
export function PetProfilePage() {
  const { id } = useParams<{ id: string }>()
  // Which of my own pets the follow button acts as.
  const activePetId = useAuthStore((s) => s.activePetId)

  const [composeOpen, setComposeOpen] = useState(false)
  const [composeKind, setComposeKind] = useState<'post' | 'story'>('post')
  const [adoptionBusy, setAdoptionBusy] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)
  const queryClient = useQueryClient()

  const profileQuery = useQuery({
    queryKey: ['pet-profile', id, activePetId],
    queryFn: () =>
      // `as` = which of my pets I'm browsing as, so `is_following` and the
      // counts belong to the profile on screen rather than to my first pet.
      socialApi.getProfile(id!, activePetId ?? undefined),
    enabled: !!id,
  })

  const postsQuery = useQuery({
    queryKey: ['pet-posts', id],
    queryFn: async () => (await socialApi.petPosts(id!)).items,
    enabled: !!id,
  })

  const profile = profileQuery.data ?? null
  const posts = postsQuery.data ?? []

  // The pet's own name, once it loads. App.tsx has already set
  // «حیوان — پازمارکت» for the route, so a slow request leaves a generic
  // title rather than the home page's.
  const petName = profile?.pet?.name
  useEffect(() => {
    if (petName) document.title = `${petName} — پازمارکت`
  }, [petName])

  const error = actionError ?? (profileQuery.isError
    ? (profileQuery.error instanceof Error ? profileQuery.error.message : 'بارگذاری انجام نشد')
    : null)

  if (profileQuery.isLoading) {
    return (
      <div className="mx-auto max-w-3xl px-4 pb-24 pt-28 sm:px-6">
        <Skeleton className="h-44 w-full rounded-3xl" />
        <Skeleton className="mt-6 h-6 w-1/3" />
        <Skeleton className="mt-3 h-4 w-2/3" />
      </div>
    )
  }

  if (error || !profile) {
    return (
      <div className="mx-auto max-w-md px-4 pb-24 pt-32 text-center">
        <span className="mx-auto grid size-16 place-items-center rounded-full bg-muted">
          <PawPrint className="size-7 text-muted-foreground/60" />
        </span>
        <p className="mt-4 text-sm font-semibold text-muted-foreground">
          {error ?? 'این پروفایل پیدا نشد'}
        </p>
      </div>
    )
  }

  const { pet, profile: p, counts } = profile
  const isOwnerMine = profile.is_owner

  return (
    <div className="mx-auto max-w-3xl px-4 pb-24 pt-24 sm:px-6">
      {/* هدر پروفایل */}
      <header data-motion-section className="overflow-hidden rounded-3xl border border-border/60 bg-card shadow-lifted">
        <div
          data-motion-item
          className="h-40 w-full bg-gradient-to-br from-paw-300/50 via-paw-200/40 to-tide-200/50 sm:h-52"
          style={
            p.cover_url
              ? { backgroundImage: `url(${p.cover_url})`, backgroundSize: 'cover', backgroundPosition: 'center' }
              : undefined
          }
        />
        <div className="relative px-5 pb-6 sm:px-7">
          <div data-motion-item className="-mt-12 flex items-end justify-between gap-4">
            <div className="flex items-end gap-4">
              {p.avatar_url ? (
                <img
                  src={mediaUrl(p.avatar_url)}
                  alt={pet.name}
                  className="size-24 rounded-3xl border-4 border-card object-cover shadow-lifted"
                />
              ) : (
                <span className="grid size-24 place-items-center rounded-3xl border-4 border-card bg-primary/10 text-primary shadow-lifted">
                  <PawPrint className="size-10" />
                </span>
              )}
            </div>
            <div className="flex items-center gap-2 pb-1">
              {isOwnerMine ? (
                <>
                  <Button
                    variant={p.adoption_status === 'available' ? 'outline' : 'ghost'}
                    className="gap-2"
                    disabled={adoptionBusy}
                    onClick={async () => {
                      setAdoptionBusy(true)
                      setActionError(null)
                      try {
                        const next = p.adoption_status === 'available' ? '' : 'available'
                        await socialApi.patchProfile(pet.id, { adoption_status: next })
                        await queryClient.invalidateQueries({ queryKey: ['pet-profile'] })
                      } catch (err) {
                        setActionError(err instanceof Error ? err.message : 'تغییر وضعیت انجام نشد')
                      } finally {
                        setAdoptionBusy(false)
                      }
                    }}
                  >
                    {adoptionBusy ? <Loader2 className="size-4 animate-spin" /> : <Heart className="size-4" />}
                    {p.adoption_status === 'available' ? 'لغو واگذاری' : 'آماده‌ی واگذاری'}
                  </Button>
                  <Button className="gap-2" onClick={() => { setComposeKind('post'); setComposeOpen(true) }}>
                    <Plus className="size-4" />
                    لحظه‌ی تازه
                  </Button>
                </>
              ) : (
                <FollowButton
                  petId={pet.id}
                  initialFollowing={profile.is_following}
                  initialCount={counts.followers}
                />
              )}
              <Button variant="ghost" size="icon" aria-label="هم‌رسانی">
                <Share2 className="size-4" />
              </Button>
            </div>
          </div>

          <div data-motion-item className="mt-4">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-extrabold tracking-tight">{pet.name}</h1>
              <Badge variant="secondary">{SPECIES_FA[pet.species] ?? pet.species}</Badge>
              {p.adoption_status === 'available' && <Badge variant="accent">آماده‌ی سرپرستی</Badge>}
              {p.adoption_status === 'adopted' && <Badge variant="secondary">سرپرستی شده 🎉</Badge>}
              {!p.is_public && <Badge variant="muted">خصوصی</Badge>}
            </div>
            {p.bio && <p className="mt-2 max-w-xl text-sm leading-relaxed text-muted-foreground">{p.bio}</p>}
            <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs font-semibold text-muted-foreground">
              <span className="inline-flex items-center gap-1">
                <MapPin className="size-3.5 text-primary" />
                تهران
              </span>
              {p.birth_date && (
                <span className="inline-flex items-center gap-1">
                  <Cake className="size-3.5 text-primary" />
                  {/* `faDate`, not the raw column. `birth_date` is an ISO
                      string from the database (`2023-05-01`), so the page
                      was showing a Gregorian date in Latin digits inside a
                      Persian page — and Jalali is what the owner reads. */}
                  {faDate(p.birth_date)}
                </span>
              )}
              <span className="inline-flex items-center gap-1">
                <PawPrint className="size-3.5 text-tide-500" />
                {faDigits(counts.posts)} لحظه
              </span>
            </div>
          </div>

          <div data-motion-item className="mt-5 grid grid-cols-3 divide-x divide-border rounded-2xl border border-border/70 bg-muted/40 text-center">
            {[
              { label: 'لحظه‌ها', value: counts.posts },
              { label: 'دنبال‌کننده', value: counts.followers, to: `/pet/${pet.id}/followers?kind=followers` },
              { label: 'دنبال‌شده', value: counts.following, to: `/pet/${pet.id}/followers?kind=following` },
            ].map((s) => {
              const inner = (
                <>
                  {/* 18px is just under the 18.66 "large text" line, so these
                      counts need 4.5 — and --primary gives 3.11 on a card.
                      paw-700 is the same hue at 4.85. */}
                  <p className="text-lg font-extrabold text-paw-700 dark:text-paw-300">{faDigits(s.value)}</p>
                  <p className="text-[11px] font-bold text-muted-foreground">{s.label}</p>
                </>
              )
              // لحظه‌ها has no list page yet, so it stays a plain cell rather
              // than a link that would go nowhere.
              return s.to ? (
                <Link
                  key={s.label}
                  to={s.to}
                  aria-label={`${s.label}: ${faDigits(s.value)}`}
                  className="px-2 py-3 transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                  {inner}
                </Link>
              ) : (
                <div key={s.label} className="px-2 py-3">
                  {inner}
                </div>
              )
            })}
          </div>
        </div>
      </header>

      {/* نوار استوری (فاز B) — فقط برای صاحب پروفایل قابل انتشار است */}
      <StoryBar
        petId={pet.id}
        petName={pet.name}
        avatarUrl={mediaUrl(p.avatar_url)}
        canPublish={isOwnerMine}
        onPublish={() => {
          setComposeKind('story')
          setComposeOpen(true)
        }}
      />

      {/* گالری */}
      {profile.gallery.length > 0 && (
        <section data-motion-section className="mt-8">
          <h2 data-motion-item className="mb-3 flex items-center gap-2 text-sm font-extrabold">
            <Heart className="size-4 text-primary" />
            گالری
          </h2>
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
            {profile.gallery.map((photo) => (
              <img
                key={photo.id}
                data-motion-item
                src={mediaUrl(photo.url)}
                alt={photo.caption ?? ''}
                loading="lazy"
                className="aspect-square w-full rounded-2xl border border-border/60 object-cover"
              />
            ))}
          </div>
        </section>
      )}

      {/* لحظات */}
      <section data-motion-section="group" className="mt-8 space-y-5">
        <h2 data-motion-item className="text-sm font-extrabold">
          لحظه‌های {pet.name}
        </h2>
        {posts.length === 0 ? (
          <EmptyFeed
            message={
              isOwnerMine
                ? 'هنوز لحظه‌ای منتشر نکرده‌اید، اولین لحظه را با همه به اشتراک بگذارید!'
                : `${pet.name} هنوز لحظه‌ای منتشر نکرده است.`
            }
          />
        ) : (
          posts.map((post) => <MomentCard key={post.id} post={post} />)
        )}
      </section>

      {isOwnerMine && (
        <CreateMomentDialog
          key={composeKind}
          open={composeOpen}
          onOpenChange={setComposeOpen}
          petId={pet.id}
          petName={pet.name}
          initialKind={composeKind}
          onCreated={() => {
            void queryClient.invalidateQueries({ queryKey: ['pet-posts'] })
            void queryClient.invalidateQueries({ queryKey: ['pet-stories'] })
          }}
        />
      )}
    </div>
  )
}
