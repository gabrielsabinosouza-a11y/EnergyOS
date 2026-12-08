import Link from "next/link";
import { ChristmasLights } from "@/components/seasonal/christmas-lights";
import styles from "./not-found-scene.module.css";

/*
 * 404 scene: sleeping moon between the digits, twinkling stars and six
 * gliding paper planes — the CodePen "CSS 404 page" structure, reskinned
 * with the app tokens (navy bg, cyan accent, Inter, DM Mono).
 */

/* Deterministic PRNG (same pattern as seasonal-decorations) so the star
 * field is identical on server and client — no hydration mismatch. */
function seeded(seed: number) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function makeStars(seed: number, count: number, minSize: number, maxSize: number) {
  const rand = seeded(seed);
  return Array.from({ length: count }, (_, i) => ({
    id: i,
    left: rand() * 100,
    top: rand() * 100,
    size: minSize + rand() * (maxSize - minSize),
    duration: 1.6 + rand() * 2.8,
    delay: -rand() * 4,
  }));
}

const BIG_STARS = makeStars(42, 30, 3, 5);
const SMALL_STARS = makeStars(1337, 30, 1.5, 2.5);

const BIRDS = [1, 2, 3, 4, 5, 6] as const;

export function NotFoundScene() {
  return (
    <div className={styles.root}>
      <div className={styles.stars} aria-hidden>
        {BIG_STARS.map((star) => (
          <span
            key={`big-${star.id}`}
            className={`${styles.star} ${styles.starBig}`}
            style={{
              left: `${star.left}%`,
              top: `${star.top}%`,
              width: star.size,
              height: star.size,
              animationDuration: `${star.duration}s`,
              animationDelay: `${star.delay}s`,
            }}
          />
        ))}
        {SMALL_STARS.map((star) => (
          <span
            key={`small-${star.id}`}
            className={`${styles.star} ${styles.starSmall}`}
            style={{
              left: `${star.left}%`,
              top: `${star.top}%`,
              width: star.size,
              height: star.size,
              animationDuration: `${star.duration}s`,
              animationDelay: `${star.delay}s`,
            }}
          />
        ))}
      </div>

      <div className={styles.birds} aria-hidden>
        {BIRDS.map((n) => (
          <div key={n} className={`${styles.bird} ${styles[`bird${n}`]}`}>
            <div className={styles.birdContainer}>
              <div className={styles.wingLeft}>
                <div className={styles.wingSkin} />
              </div>
              <div className={styles.wingRight}>
                <div className={styles.wingSkin} />
              </div>
            </div>
          </div>
        ))}
      </div>

      <div className={styles.lights} aria-hidden>
        <ChristmasLights />
      </div>

      <div className={styles.content}>
        <p className={styles.eyebrow}>Erro 404</p>
        <h1 className={styles.title} aria-label="Erro 404, página não encontrada">
          <span aria-hidden>4</span>
          <span className={styles.moonSlot} aria-hidden>
            <span className={styles.moon}>
              <span className={styles.face}>
                <span className={styles.eye} />
                <span className={styles.eye} />
                <span className={styles.mouth} />
              </span>
            </span>
          </span>
          <span aria-hidden>4</span>
        </h1>
        <p className={styles.subtitle}>Ops. Parece que você pegou o caminho errado.</p>
        <Link href="/dashboard" className={`${styles.button} primary-button`}>
          Voltar para o início
        </Link>
      </div>
    </div>
  );
}
