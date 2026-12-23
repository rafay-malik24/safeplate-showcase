/**
 * Reviews on the Restaurant page: the summary as text ("4.2 out of 5 · 12 reviews", never star glyphs), the list
 * (name, "4 out of 5", date, the review as plain text), and a calm line that reviews are diners' opinions while
 * results are the City's inspections. Signed in: write or edit your review (one per person per place, posting
 * again replaces it; prefilled from your own review), a 1–5 rating as a labelled radio group and a text box with a
 * counter (2,000 characters, the shared ReviewBody schema). Signed out: a sign-in prompt that returns here.
 */
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { useLocation } from "react-router";
import { ReviewBody, type EstablishmentDetail, type Review } from "@safeplate/shared";
import { isApiError, useAddReview, useReviews, useSession } from "../../data";
import { Button, ErrorState, FieldError, Icon, Segmented, SkeletonLines, TextArea, formatDate, placeName, plural, useToast } from "../../ui";

const MAX = 2000;
const SHOWN = 5;
type Rating = "1" | "2" | "3" | "4" | "5";
const RATINGS: { id: Rating; label: string }[] = (["1", "2", "3", "4", "5"] as const).map((id) => ({ id, label: id }));

/** "4.2 out of 5 · 12 reviews" | "No reviews yet" */
export function reviewSummaryLine(s: EstablishmentDetail["reviewSummary"]): string {
  if (!s.count || s.average == null) return "No reviews yet";
  return `${s.average.toFixed(1)} out of 5 · ${plural(s.count, "review")}`;
}

export function Reviews({ place, level = 3 }: { place: EstablishmentDetail; level?: 3 | 4 }) {
  const q = useReviews(place.licenseNo);
  const session = useSession();
  const [all, setAll] = useState(false);
  const items = q.data?.items ?? [];
  const mine = items.find((r) => r.mine) ?? null;
  const H = `h${level}` as "h3";
  const list = all ? items : items.slice(0, SHOWN);

  return (
    <div className="rv">
      <p className="rv-note">
        <Icon name="info" size={18} />
        <span>Reviews are diners' opinions, posted on SafePlate. The results above are the City's inspections.</span>
      </p>

      {session.status === "loading" ? null : session.user ? (
        q.isPending ? null : <ReviewForm key={mine?.reviewId ?? "new"} place={place} mine={mine} level={level} />
      ) : (
        <SignInToReview place={place} level={level} />
      )}

      <div className="rv-listwrap">
        <H className="rv-h">{items.length ? `What diners say` : "No reviews yet"}</H>
        {q.isPending ? (
          <div className="rv-sk" aria-hidden="true"><SkeletonLines n={4} /></div>
        ) : q.isError ? (
          <ErrorState compact level={4} title="Reviews didn't load" body="Check your connection and try again." onRetry={() => void q.refetch()} retrying={q.isFetching} />
        ) : items.length ? (
          <>
            <ul className="rv-list" role="list">
              {list.map((r) => <ReviewItem key={r.reviewId} r={r} />)}
            </ul>
            {items.length > SHOWN ? (
              <Button variant="secondary" size="sm" className="rv-more" aria-expanded={all} onClick={() => setAll((a) => !a)}>
                {all ? "Show fewer reviews" : `Show all ${plural(items.length, "review")}`}
              </Button>
            ) : null}
          </>
        ) : (
          <p className="rv-empty">Nobody has reviewed {placeName(place)} on SafePlate yet.</p>
        )}
      </div>
    </div>
  );
}

function ReviewItem({ r }: { r: Review }) {
  return (
    <li className="rv-item">
      <div className="rv-item__head">
        <span className="rv-name">{r.userName}{r.mine ? <span className="rv-you"> · your review</span> : null}</span>
        <span className="rv-score">{r.rating} out of 5</span>
        <time className="rv-date" dateTime={r.createdAt}>{formatDate(r.createdAt.slice(0, 10))}</time>
      </div>
      <p className="rv-body">{r.body}</p>
    </li>
  );
}

function SignInToReview({ place, level }: { place: EstablishmentDetail; level: 3 | 4 }) {
  const location = useLocation();
  const next = encodeURIComponent(location.pathname + location.search);
  const H = `h${level}` as "h3";
  return (
    <div className="rv-signin">
      <H className="rv-h">Write a review</H>
      <p>Sign in to share how your visit to {placeName(place)} went. One review per person; you can edit yours later.</p>
      <div className="rv-signin__acts">
        <Button variant="primary" icon="login" to={`/login?next=${next}`}>Sign in to review</Button>
      </div>
    </div>
  );
}

function ReviewForm({ place, mine, level }: { place: EstablishmentDetail; mine: Review | null; level: 3 | 4 }) {
  const add = useAddReview();
  const toast = useToast();
  const uid = useId();
  const [rating, setRating] = useState<Rating | "">(mine ? (String(mine.rating) as Rating) : "");
  const [body, setBody] = useState(mine?.body ?? "");
  const [errors, setErrors] = useState<{ rating?: string; body?: string; form?: string }>({});
  const [tried, setTried] = useState(false);
  const ratingRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const H = `h${level}` as "h3";
  const name = placeName(place);
  const left = MAX - body.length;

  const check = (r: Rating | "", b: string) => {
    const out: typeof errors = {};
    if (!r) out.rating = "Choose a rating from 1 to 5.";
    const parsed = ReviewBody.shape.body.safeParse(b);
    if (!parsed.success) out.body = b.trim() ? `Keep it to ${MAX.toLocaleString("en-US")} characters.` : "Write a few words about your visit.";
    return out;
  };
  // after the first try, errors update as you fix them
  useEffect(() => { if (tried) setErrors((e) => ({ ...check(rating, body), form: e.form })); }, [rating, body, tried]); // eslint-disable-line react-hooks/exhaustive-deps

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (add.isPending) return;
    setTried(true);
    const errs = check(rating, body);
    setErrors(errs);
    if (errs.rating) { ratingRef.current?.querySelector<HTMLElement>('[role="radio"][tabindex="0"]')?.focus(); return; }
    if (errs.body) { bodyRef.current?.focus(); return; }
    try {
      await add.mutateAsync({ licenseNo: place.licenseNo, rating: Number(rating), body: body.trim() });
      setTried(false);
      const text = mine ? `Your review of ${name} is updated.` : `Your review of ${name} is posted.`;
      toast({ text, icon: "check" }); // the toast's own polite live region says it
    } catch (err) {
      setErrors({ form: isApiError(err) && err.status === 401 ? "You've been signed out. Sign in again to post your review." : "Your review wasn't posted. Check your connection and try again." });
    }
  };

  return (
    <form className="rv-form" noValidate onSubmit={submit} aria-labelledby={`${uid}-h`}>
      <H className="rv-h" id={`${uid}-h`}>{mine ? "Edit your review" : "Write a review"}</H>
      {mine ? <p className="rv-hint">You reviewed {name} on {formatDate(mine.createdAt.slice(0, 10))}. Posting again replaces your review.</p> : null}
      <div ref={ratingRef} className="rv-rating">
        <Segmented<Rating> label="Your rating, 1 to 5" options={RATINGS} value={rating as Rating} onChange={setRating} />
        <p className="rv-hint">1 is the lowest, 5 the highest.</p>
        {errors.rating ? <FieldError>{errors.rating}</FieldError> : null}
      </div>
      <TextArea
        ref={bodyRef}
        label="Your review"
        hint="What was your visit like? Plain text; your name shows with it."
        rows={5}
        value={body}
        maxLength={MAX}
        error={errors.body}
        aria-describedby={`${uid}-count`}
        onChange={(e) => setBody(e.target.value)}
        after={
          <p className="rv-count" id={`${uid}-count`}>
            <span aria-hidden="true">{body.length.toLocaleString("en-US")} / {MAX.toLocaleString("en-US")}</span>
            <span className="sr-only">{left <= 100 ? `${left} characters left` : `Up to ${MAX.toLocaleString("en-US")} characters`}</span>
          </p>
        }
      />
      {left <= 100 ? <p className="sr-only" aria-live="polite">{left} characters left</p> : null}
      {errors.form ? <div role="alert"><FieldError>{errors.form}</FieldError></div> : null}
      <div className="rv-acts">
        <Button type="submit" variant="primary" icon="check" loading={add.isPending}>
          {add.isPending ? "Posting…" : mine ? "Update review" : "Post review"}
        </Button>
      </div>
    </form>
  );
}
