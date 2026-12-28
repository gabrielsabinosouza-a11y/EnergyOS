import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

/**
 * Native port of the website landing page (src/components/landing/*).
 * Same sections, order, copy, colors and assets — rebuilt with
 * react-native-reanimated instead of framer-motion.
 */

const C = {
  bg0: '#03070f',
  bg1: '#050b15',
  copy: '#eef5fc',
  secondary: '#aab8c8',
  subtle: '#7f91a5',
  cyan: '#6dd3ff',
  cyanDeep: '#48b8e8',
  card: 'rgba(255,255,255,0.035)',
  cardBorder: 'rgba(226,241,255,0.09)',
  amber: '#ffd76b',
};

const A = {
  xp: require('../../../assets/landing/xp.png'),
  streak: require('../../../assets/landing/streak_alive.png'),
  sleep: require('../../../assets/landing/good_sleep.png'),
  focus: require('../../../assets/landing/focus.png'),
  flame: require('../../../assets/landing/flame_full.png'),
  calendar: require('../../../assets/landing/calendar.png'),
  target: require('../../../assets/landing/target.png'),
  graph: require('../../../assets/landing/graph.png'),
  friends: require('../../../assets/landing/friends.png'),
  store: require('../../../assets/landing/store.png'),
  firstPlace: require('../../../assets/landing/first_place.png'),
  logo: require('../../../assets/landing/logo.png'),
};

function Icon({ src, size = 20 }: { src: number; size?: number }) {
  return <Image source={src} style={{ width: size, height: size }} contentFit="contain" />;
}

function Eyebrow({ children, light }: { children: ReactNode; light?: boolean }) {
  return (
    <Text style={[styles.eyebrow, light && { color: C.cyan }]}>{children}</Text>
  );
}

function GlowButton({
  label,
  onPress,
  secondary,
  small,
}: {
  label: string;
  onPress: () => void;
  secondary?: boolean;
  small?: boolean;
}) {
  const scale = useSharedValue(1);
  const anim = useAnimatedStyle(() => ({ transform: [{ scale: scale.get() }] }));
  return (
    <Animated.View style={anim}>
      <Pressable
        onPress={onPress}
        onPressIn={() => {
          scale.set(withTiming(0.96, { duration: 120 }));
        }}
        onPressOut={() => {
          scale.set(withTiming(1, { duration: 160 }));
        }}
        style={({ pressed }) => [
          styles.button,
          secondary && styles.buttonSecondary,
          small && { paddingVertical: 10, paddingHorizontal: 18 },
          pressed && { opacity: 0.85 },
        ]}>
        {secondary ? (
          <Text style={[styles.buttonText, { color: C.copy }]}>{label}</Text>
        ) : (
          <LinearGradient
            colors={['#e8f8ff', '#a8e5ff', '#74d6ff']}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={styles.buttonGradient}>
            <Text style={[styles.buttonText, { color: '#06111b' }]}>{label}</Text>
          </LinearGradient>
        )}
      </Pressable>
    </Animated.View>
  );
}

function Reveal({
  children,
  delay = 0,
  style,
}: {
  children: ReactNode;
  delay?: number;
  style?: object;
}) {
  const reduced = useReducedMotion();
  const opacity = useSharedValue(reduced ? 1 : 0);
  const ty = useSharedValue(reduced ? 0 : 18);
  useEffect(() => {
    if (reduced) return;
    const t = setTimeout(() => {
      opacity.set(withTiming(1, { duration: 650, easing: Easing.out(Easing.cubic) }));
      ty.set(withTiming(0, { duration: 650, easing: Easing.out(Easing.cubic) }));
    }, delay);
    return () => clearTimeout(t);
  }, [delay, opacity, reduced, ty]);
  const anim = useAnimatedStyle(() => ({
    opacity: opacity.get(),
    transform: [{ translateY: ty.get() }],
  }));
  return <Animated.View style={[style, anim]}>{children}</Animated.View>;
}

function Section({ children, style }: { children: ReactNode; style?: object }) {
  return <View style={[styles.section, style]}>{children}</View>;
}

function Card({ children, style }: { children: ReactNode; style?: object }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

// ─── Hero preview card (interactive, mirrors web) ────────────────────────────

const HERO_TASKS = [
  { label: 'Check-in de energia', icon: A.xp },
  { label: 'Dormir 7h30', icon: A.sleep },
  { label: 'Focar 25 min', icon: A.focus },
  { label: 'Treino', icon: A.flame },
  { label: 'Ler 10 páginas', icon: A.calendar },
];

function HeroPreview() {
  const [done, setDone] = useState([true, true, false, false, false]);
  const completed = done.filter(Boolean).length;
  return (
    <Card style={styles.heroCard}>
      <View style={styles.heroCardHeader}>
        <View>
          <Text style={styles.heroKicker}>PRÉVIA ILUSTRATIVA · HOJE</Text>
          <Text style={styles.heroCardTitle}>Seu dia hoje</Text>
        </View>
        <Text style={styles.heroTotal}>
          {completed}/{HERO_TASKS.length} · {completed * 10} XP
        </Text>
      </View>
      {HERO_TASKS.map((task, i) => (
        <Pressable
          key={task.label}
          onPress={() =>
            setDone((items) => items.map((v, j) => (j === i ? !v : v)))
          }
          style={[styles.heroRow, done[i] && styles.heroRowDone]}>
          <Icon src={task.icon} size={22} />
          <Text style={[styles.heroRowLabel, done[i] && { color: C.cyan }]}>{task.label}</Text>
          <Text style={styles.heroCheck}>{done[i] ? '✓' : ''}</Text>
          {done[i] ? (
            <View style={styles.xpChip}>
              <Icon src={A.xp} size={13} />
              <Text style={styles.xpChipText}>+10 XP</Text>
            </View>
          ) : null}
        </Pressable>
      ))}
      <View style={styles.progressTrack}>
        <View style={[styles.progressFill, { width: `${(completed / HERO_TASKS.length) * 100}%` }]} />
      </View>
      <View style={styles.heroFooter}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Icon src={A.streak} size={16} />
          <Text style={styles.heroFooterText}>Sequência</Text>
        </View>
        <Text style={styles.heroFooterText}>{completed === HERO_TASKS.length ? 13 : 12} dias</Text>
      </View>
    </Card>
  );
}

// ─── LED count-up number ─────────────────────────────────────────────────────

function LedNumber({ value, label, target, suffix = '', amber }: {
  value: string; label: string; target?: number; suffix?: string; amber?: boolean;
}) {
  const [display, setDisplay] = useState(target ? 0 : value);
  useEffect(() => {
    if (target == null) return;
    const start = Date.now();
    const dur = 1200;
    const id = setInterval(() => {
      const p = Math.min(1, (Date.now() - start) / dur);
      setDisplay(Math.round(target * (1 - Math.pow(1 - p, 3))));
      if (p >= 1) clearInterval(id);
    }, 40);
    return () => clearInterval(id);
  }, [target]);
  const text = target != null ? `${display}${suffix}` : value;
  return (
    <View style={styles.ledItem}>
      <Text style={[styles.ledValue, amber && { color: C.amber }]}>{text}</Text>
      <Text style={styles.ledLabel}>{label}</Text>
    </View>
  );
}

// ─── How it works ────────────────────────────────────────────────────────────

const STEPS = [
  {
    number: '01',
    label: 'CONSISTÊNCIA',
    title: 'Seu ano em quadrados.',
    text: 'Cada check-in vira um quadrado. Veja sua constância ganhar forma.',
    icon: A.calendar,
  },
  {
    number: '02',
    label: 'REGISTROS',
    title: 'Cada sessão deixa uma marca.',
    text: 'Cada sessão de foco planta uma energia no seu jardim.',
    icon: A.flame,
  },
  {
    number: '03',
    label: 'MEDIDA',
    title: 'Foco no seu ritmo.',
    text: 'Escolha de 10 a 120 minutos e foque no seu ritmo.',
    icon: A.focus,
  },
];

function StepPreview({ index }: { index: number }) {
  // Compact visual per step: calendar grid / garden flame / timer ring.
  if (index === 0) {
    return (
      <View style={styles.previewGrid}>
        {Array.from({ length: 20 }).map((_, i) => (
          <View key={i} style={[styles.previewCell, i % 3 !== 2 && { backgroundColor: 'rgba(109,211,255,0.35)' }]} />
        ))}
      </View>
    );
  }
  if (index === 1) {
    return (
      <View style={{ alignItems: 'center', gap: 10 }}>
        <Icon src={A.flame} size={56} />
        <Text style={styles.previewCaption}>Energia plantada no jardim</Text>
      </View>
    );
  }
  return (
    <View style={{ alignItems: 'center', gap: 10 }}>
      <View style={styles.ringOuter}>
        <View style={styles.ringInner}>
          <Icon src={A.focus} size={34} />
        </View>
      </View>
      <Text style={styles.previewCaption}>25 min de foco</Text>
    </View>
  );
}

function HowItWorks() {
  const [active, setActive] = useState(0);
  const interacted = useRef(false);
  const reduced = useReducedMotion();

  useEffect(() => {
    if (reduced) return;
    const id = setInterval(() => {
      if (!interacted.current) setActive((i) => (i + 1) % STEPS.length);
    }, 5000);
    return () => clearInterval(id);
  }, [reduced]);

  const select = (i: number) => {
    interacted.current = true;
    setActive(i);
  };
  const step = STEPS[active];

  return (
    <View style={styles.howRow}>
      <View style={styles.howSteps}>
        {STEPS.map((s, i) => (
          <Pressable key={s.number} onPress={() => select(i)} style={styles.howStepBtn}>
            <Text style={[styles.howNumber, i === active && { color: C.cyan }]}>{s.number}</Text>
            <View style={{ flex: 1 }}>
              <Text style={[styles.howLabel, i === active && { color: C.cyan }]}>{s.label}</Text>
              <Text style={[styles.howTitle, i === active && { color: C.copy }]}>{s.title}</Text>
            </View>
            {i === active ? <View style={styles.howActiveDot} /> : null}
          </Pressable>
        ))}
      </View>
      <Card style={styles.howPreview}>
        <Eyebrow>{step.label} · Prévia ilustrativa</Eyebrow>
        <Text style={styles.howPreviewTitle}>{step.title}</Text>
        <Text style={styles.howPreviewText}>{step.text}</Text>
        <StepPreview index={active} />
      </Card>
    </View>
  );
}

// ─── Marquee ticker ──────────────────────────────────────────────────────────

const HABITS = ['SONO', 'FOCO', 'ESTUDO', 'MOVIMENTO', 'PAUSAS', 'HÁBITOS', 'METAS', 'CHECK-IN'];

function Ticker() {
  const reduced = useReducedMotion();
  const [paused, setPaused] = useState(false);
  const x = useSharedValue(0);
  useEffect(() => {
    if (reduced || paused) {
      x.set(withTiming(0, { duration: 200 }));
      return;
    }
    x.set(withRepeat(withTiming(-800, { duration: 22000, easing: Easing.linear }), -1, false));
  }, [paused, reduced, x]);
  const anim = useAnimatedStyle(() => ({ transform: [{ translateX: x.get() }] }));
  const row = [...HABITS, ...HABITS, ...HABITS];
  return (
    <View style={styles.tickerWrap}>
      <View style={styles.tickerMask}>
        <Animated.View style={[styles.tickerTrack, anim]}>
          {row.map((h, i) => (
            <View key={i} style={styles.tickerItem}>
              <View style={styles.tickerDot} />
              <Text style={styles.tickerText}>{h}</Text>
            </View>
          ))}
        </Animated.View>
      </View>
      {!reduced ? (
        <Pressable onPress={() => setPaused((p) => !p)} style={styles.tickerToggle}>
          <Text style={styles.tickerToggleText}>{paused ? 'Retomar faixa' : 'Pausar faixa'}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

// ─── Feature cards ───────────────────────────────────────────────────────────

const FEATURES: { icon: number; eyebrow: string; title: string; text: string; amber?: boolean; wide?: boolean }[] = [
  { icon: A.focus, eyebrow: 'FOCO', title: 'Um espaço para focar de verdade.', text: 'Use o timer de foco, acompanhe sessões e convide pessoas para salas compartilhadas.', wide: true },
  { icon: A.calendar, eyebrow: 'ORGANIZAÇÃO', title: 'Tarefas que saem da cabeça.', text: 'Planeje a semana, organize o kanban e acompanhe tarefas recorrentes em um só lugar.' },
  { icon: A.target, eyebrow: 'METAS E HÁBITOS', title: 'Consistência sem perfeccionismo.', text: 'Defina metas, acompanhe hábitos e registre o progresso com flexibilidade.' },
  { icon: A.flame, eyebrow: 'ENERGIA E BEM-ESTAR', title: 'Conecte seus hábitos ao seu ritmo.', text: 'Registre sono, estudo, treino e energia. Explore relatórios, calendário e tendências pessoais.' },
  { icon: A.streak, eyebrow: 'PROGRESSO', title: 'Veja seu esforço ganhar forma.', text: 'Transforme sessões de foco em energias no jardim, acompanhe streaks e desbloqueie conquistas.', amber: true },
  { icon: A.xp, eyebrow: 'MISSÕES DIÁRIAS', title: 'Celebre cada avanço.', text: 'Complete quests, acompanhe seu XP e resgate recompensas por pequenas vitórias.' },
  { icon: A.friends, eyebrow: 'JUNTO É MAIS LEVE', title: 'Compartilhe o caminho, se quiser.', text: 'Encontre amigos, participe de grupos, salas de foco e ligas semanais.', wide: true },
  { icon: A.store, eyebrow: 'PERSONALIZAÇÃO', title: 'Deixe o espaço com a sua cara.', text: 'Explore a loja de itens, personalize seu perfil e configure lembretes para a sua rotina.' },
  { icon: A.firstPlace, eyebrow: 'CONQUISTAS', title: 'Reconheça o caminho percorrido.', text: 'Desbloqueie emblemas e acompanhe marcos individuais ou com seu grupo.' },
  { icon: A.graph, eyebrow: 'VISÃO PESSOAL', title: 'Entenda sua evolução com contexto.', text: 'Consulte calendário de consistência, resumo mensal e relatórios de sono, estudo, tarefas e metas.', wide: true },
];

function Features() {
  return (
    <View style={styles.featuresGrid}>
      {FEATURES.map((f, i) => (
        <Reveal key={f.eyebrow} delay={(i % 2) * 90} style={f.wide ? styles.featureWide : styles.featureHalf}>
          <Card style={[styles.featureCard, f.amber && { borderColor: 'rgba(255,215,107,0.25)' }]}>
            <View style={[styles.featureIconWrap, f.amber && { backgroundColor: 'rgba(255,215,107,0.12)' }]}>
              <Icon src={f.icon} size={20} />
            </View>
            <Eyebrow light={f.amber}>{f.eyebrow}</Eyebrow>
            <Text style={styles.featureTitle}>{f.title}</Text>
            <Text style={styles.featureText}>{f.text}</Text>
          </Card>
        </Reveal>
      ))}
    </View>
  );
}

// ─── Main page ───────────────────────────────────────────────────────────────

export function LandingPage() {
  const insets = useSafeAreaInsets();
  const scrollRef = useRef<ScrollView>(null);
  const howRef = useRef<View>(null);
  const [scrolled, setScrolled] = useState(false);
  const year = new Date().getFullYear();

  const onScroll = useCallback((e: NativeSyntheticEvent<NativeScrollEvent>) => {
    setScrolled(e.nativeEvent.contentOffset.y > 24);
  }, []);

  const scrollToHow = () => {
    howRef.current?.measureLayout(
      scrollRef.current as never,
      (_x, y) => scrollRef.current?.scrollTo({ y: Math.max(0, y - 70), animated: true }),
      () => {},
    );
  };

  const openExternal = (url: string) => void Linking.openURL(url);

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <LinearGradient
        colors={['#03070f', '#050b15', '#03070f']}
        locations={[0, 0.5, 1]}
        style={StyleSheet.absoluteFill}
      />
      <ScrollView
        ref={scrollRef}
        onScroll={onScroll}
        scrollEventThrottle={16}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 40 }}>
        {/* Nav */}
        <View style={[styles.nav, scrolled && styles.navScrolled]}>
          <View style={styles.navBrand}>
            <Icon src={A.logo} size={26} />
            <Text style={styles.navBrandText}>energy<Text style={{ color: C.cyan }}>OS</Text></Text>
          </View>
          <View style={styles.navRight}>
            <GlowButton small secondary label="Entrar" onPress={() => router.push('/(auth)/sign-in')} />
          </View>
        </View>

        {/* Hero */}
        <Section style={styles.hero}>
          <Reveal>
            <View style={styles.badge}>
              <Text style={styles.badgeText}>✳  Novo: check-ins em 10 segundos</Text>
            </View>
          </Reveal>
          <Reveal delay={120}>
            <Text style={styles.heroTitle}>{'Seu dia começa\npor '}<Text style={styles.heroEm}>como você está.</Text></Text>
          </Reveal>
          <Reveal delay={220}>
            <Text style={styles.heroLede}>
              Em um minuto, registre sua energia, sono ou foco e escolha o próximo passo que cabe no seu ritmo.
            </Text>
          </Reveal>
          <Reveal delay={320}>
            <View style={styles.heroActions}>
              <GlowButton label="Criar minha conta" onPress={() => router.push('/(auth)/sign-up')} />
              <GlowButton label="Ver como funciona" secondary onPress={scrollToHow} />
            </View>
          </Reveal>
          <Reveal delay={400}>
            <View style={styles.trustNote}>
              <Icon src={A.xp} size={13} />
              <Text style={styles.trustText}>Produtividade com presença, não pressão.</Text>
            </View>
          </Reveal>
          <Reveal delay={260} style={styles.heroArt}>
            <HeroPreview />
          </Reveal>
        </Section>

        {/* Overview */}
        <Section>
          <Reveal>
            <Eyebrow>ENERGIA • FOCO • CONSISTÊNCIA</Eyebrow>
            <Text style={styles.h2}>{'Uma visão mais completa\n'}<Text style={styles.h2em}>do seu dia a dia.</Text></Text>
            <Text style={styles.body}>
              O energyOS reúne ferramentas para você se conhecer melhor, cuidar da rotina e seguir avançando com intenção.
            </Text>
          </Reveal>
          <Reveal delay={120}>
            <Card style={styles.telemetry}>
              <View style={{ flex: 1, minWidth: 140 }}>
                <Eyebrow>SUA ROTINA, EM PERSPECTIVA</Eyebrow>
                <Text style={styles.telemetryIntro}>Um painel para acompanhar o que importa para você.</Text>
              </View>
              <LedNumber value="7H 42M" label="sono · exemplo visual" />
              <LedNumber value="78%" label="energia · exemplo visual" target={78} suffix="%" />
              <LedNumber value="12 DIAS" label="streak · exemplo visual" target={12} suffix=" DIAS" amber />
              <LedNumber value="25 MIN" label="foco · exemplo visual" target={25} suffix=" MIN" />
            </Card>
          </Reveal>
        </Section>

        {/* How it works */}
        <View ref={howRef} collapsable={false}>
          <Section>
            <Reveal>
              <Eyebrow>COMO FUNCIONA</Eyebrow>
              <Text style={styles.h2}>Do check-in à próxima pequena vitória.</Text>
            </Reveal>
            <Reveal delay={120}>
              <HowItWorks />
            </Reveal>
          </Section>
        </View>

        {/* Features */}
        <Section>
          <Reveal>
            <Eyebrow>FEITO PARA A VIDA REAL</Eyebrow>
            <Text style={styles.h2}>{'Mais do que uma lista.\n'}<Text style={styles.h2em}>Um sistema para você.</Text></Text>
            <Text style={styles.body}>
              Comece pelo essencial e descubra aos poucos as ferramentas que apoiam seu caminho.
            </Text>
          </Reveal>
          <Features />
        </Section>

        {/* Ticker */}
        <Section>
          <Reveal>
            <Eyebrow>PEQUENOS PASSOS TAMBÉM CONTAM</Eyebrow>
            <Text style={styles.h2}>Seu ritmo não precisa ser igual ao de ninguém.</Text>
          </Reveal>
          <Reveal delay={120}>
            <Ticker />
          </Reveal>
        </Section>

        {/* Founder */}
        <Section style={styles.founder}>
          <Reveal>
            <View style={styles.founderEmblem}>
              <Icon src={A.logo} size={54} />
            </View>
          </Reveal>
          <Reveal delay={120} style={{ flex: 1 }}>
            <Eyebrow>A IDEIA POR TRÁS DO ENERGYOS</Eyebrow>
            <Text style={styles.founderQuote}>
              “Cuidar da própria rotina pode começar com uma pergunta simples:{' '}\n<em>como está sua energia hoje?</em>”
            </Text>
            <Text style={styles.body}>
              O energyOS aproxima planejamento e autocuidado para ajudar você a enxergar seus padrões sem transformar cada dia em uma cobrança.
            </Text>
            <Text style={styles.founderSig}>Uma ferramenta para seguir no seu ritmo.</Text>
          </Reveal>
        </Section>

        {/* Final CTA */}
        <Section style={styles.final}>
          <Reveal>
            <View style={styles.badge}>
              <Icon src={A.xp} size={14} />
              <Text style={styles.badgeText}>SEU PRÓXIMO PASSO COMEÇA AQUI</Text>
            </View>
            <Text style={styles.h2}>{'Comece de onde\n'}<Text style={styles.h2em}>você está.</Text></Text>
            <Text style={[styles.body, { marginBottom: 24 }]}>
              Faça seu primeiro check-in e descubra uma forma mais consciente de organizar o dia.
            </Text>
            <GlowButton label="Criar minha conta" onPress={() => router.push('/(auth)/sign-up')} />
          </Reveal>
        </Section>

        {/* Footer */}
        <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, 20) }]}>
          <View style={styles.navBrand}>
            <Icon src={A.logo} size={20} />
            <Text style={styles.navBrandText}>energy<Text style={{ color: C.cyan }}>OS</Text></Text>
          </View>
          <Text style={styles.footerTag}>Seu ritmo, com clareza.</Text>
          <View style={styles.footerLinks}>
            <Pressable onPress={scrollToHow}><Text style={styles.footerLink}>Como funciona</Text></Pressable>
            <Pressable onPress={() => openExternal('https://energyos.app/privacy')}><Text style={styles.footerLink}>Política de Privacidade</Text></Pressable>
            <Pressable onPress={() => openExternal('https://energyos.app/terms')}><Text style={styles.footerLink}>Termos</Text></Pressable>
            <Pressable onPress={() => router.push('/(auth)/sign-in')}><Text style={styles.footerLink}>Entrar</Text></Pressable>
          </View>
          <Text style={styles.footerCopy}>© {year} energyOS</Text>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg0 },
  nav: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 20, paddingVertical: 14,
  },
  navScrolled: { backgroundColor: 'rgba(3,7,15,0.82)' },
  navBrand: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  navBrandText: { color: C.copy, fontSize: 18, fontWeight: '700', letterSpacing: 0.5 },
  navRight: { flexDirection: 'row', gap: 10 },
  section: { paddingHorizontal: 20, paddingVertical: 28, gap: 18 },
  hero: { paddingTop: 32, alignItems: 'stretch' },
  badge: {
    flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start',
    borderWidth: 1, borderColor: C.cardBorder, borderRadius: 999,
    backgroundColor: C.card, paddingHorizontal: 14, paddingVertical: 7,
  },
  badgeText: { color: C.cyan, fontSize: 12, fontWeight: '600', letterSpacing: 0.6 },
  heroTitle: { color: '#fff', fontSize: 40, lineHeight: 46, fontWeight: '800', marginTop: 18 },
  heroEm: { fontStyle: 'italic', color: C.cyan },
  heroLede: { color: C.secondary, fontSize: 16, lineHeight: 24, marginTop: 14, maxWidth: 420 },
  heroActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginTop: 24 },
  trustNote: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 18 },
  trustText: { color: C.subtle, fontSize: 13 },
  heroArt: { marginTop: 28 },
  button: { borderRadius: 999, overflow: 'hidden' },
  buttonSecondary: {
    borderWidth: 1, borderColor: 'rgba(109,211,255,0.28)',
    backgroundColor: 'rgba(255,255,255,0.035)',
  },
  buttonGradient: { paddingVertical: 13, paddingHorizontal: 26, alignItems: 'center' },
  buttonText: { fontSize: 15, fontWeight: '700' },
  card: {
    backgroundColor: C.card, borderWidth: 1, borderColor: C.cardBorder,
    borderRadius: 20, padding: 18,
  },
  heroCard: { gap: 10 },
  heroCardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  heroKicker: { color: C.subtle, fontSize: 10, letterSpacing: 1.2, fontWeight: '600' },
  heroCardTitle: { color: C.copy, fontSize: 18, fontWeight: '700', marginTop: 2 },
  heroTotal: { color: C.cyan, fontSize: 13, fontWeight: '700' },
  heroRow: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    borderRadius: 14, paddingVertical: 10, paddingHorizontal: 12,
    backgroundColor: 'rgba(255,255,255,0.02)',
  },
  heroRowDone: { backgroundColor: 'rgba(109,211,255,0.07)' },
  heroRowLabel: { color: C.copy, fontSize: 14, flex: 1 },
  heroCheck: { color: C.cyan, fontSize: 15, fontWeight: '700', width: 16, textAlign: 'center' },
  xpChip: {
    flexDirection: 'row', alignItems: 'center', gap: 4,
    backgroundColor: 'rgba(109,211,255,0.12)', borderRadius: 999, paddingHorizontal: 8, paddingVertical: 3,
  },
  xpChipText: { color: C.cyan, fontSize: 11, fontWeight: '700' },
  progressTrack: { height: 6, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.08)', overflow: 'hidden' },
  progressFill: { height: '100%', borderRadius: 3, backgroundColor: C.cyan },
  heroFooter: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  heroFooterText: { color: C.secondary, fontSize: 13, fontWeight: '600' },
  h2: { color: '#fff', fontSize: 30, lineHeight: 36, fontWeight: '800', marginTop: 10 },
  h2em: { fontStyle: 'italic', color: C.cyan },
  body: { color: C.secondary, fontSize: 15, lineHeight: 23, marginTop: 10 },
  eyebrow: { color: C.subtle, fontSize: 11, fontWeight: '700', letterSpacing: 1.6 },
  telemetry: { flexDirection: 'row', flexWrap: 'wrap', gap: 18, alignItems: 'center' },
  telemetryIntro: { color: C.secondary, fontSize: 12, lineHeight: 17, marginTop: 6 },
  ledItem: { alignItems: 'center', minWidth: 72 },
  ledValue: { color: C.copy, fontSize: 17, fontWeight: '800', fontVariant: ['tabular-nums'] },
  ledLabel: { color: C.subtle, fontSize: 10, marginTop: 4, textAlign: 'center' },
  howRow: { flexDirection: 'column', gap: 16 },
  howSteps: { gap: 4 },
  howStepBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 14,
    paddingVertical: 12, paddingHorizontal: 8, borderRadius: 14,
  },
  howNumber: { color: C.subtle, fontSize: 13, fontWeight: '800', fontVariant: ['tabular-nums'], width: 26 },
  howLabel: { color: C.subtle, fontSize: 10, fontWeight: '700', letterSpacing: 1.2 },
  howTitle: { color: C.secondary, fontSize: 15, fontWeight: '600', marginTop: 2 },
  howActiveDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: C.cyan },
  howPreview: { gap: 12 },
  howPreviewTitle: { color: C.copy, fontSize: 18, fontWeight: '700' },
  howPreviewText: { color: C.secondary, fontSize: 14, lineHeight: 21 },
  previewGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 },
  previewCell: { width: 30, height: 30, borderRadius: 6, backgroundColor: 'rgba(255,255,255,0.05)' },
  ringOuter: {
    width: 110, height: 110, borderRadius: 55, borderWidth: 6, borderColor: 'rgba(109,211,255,0.5)',
    alignItems: 'center', justifyContent: 'center', marginTop: 8,
  },
  ringInner: {
    width: 88, height: 88, borderRadius: 44, backgroundColor: 'rgba(109,211,255,0.08)',
    alignItems: 'center', justifyContent: 'center',
  },
  previewCaption: { color: C.secondary, fontSize: 13, marginTop: 4 },
  featuresGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 14 },
  featureWide: { width: '100%' },
  featureHalf: { width: '47%', flexGrow: 1 },
  featureCard: { gap: 8, minHeight: 150 },
  featureIconWrap: {
    width: 36, height: 36, borderRadius: 12,
    backgroundColor: 'rgba(109,211,255,0.1)', alignItems: 'center', justifyContent: 'center',
  },
  featureTitle: { color: C.copy, fontSize: 16, fontWeight: '700', lineHeight: 21 },
  featureText: { color: C.secondary, fontSize: 13, lineHeight: 19 },
  tickerWrap: { gap: 12 },
  tickerMask: { overflow: 'hidden' },
  tickerTrack: { flexDirection: 'row', gap: 28, width: 2400 },
  tickerItem: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  tickerDot: { width: 5, height: 5, borderRadius: 3, backgroundColor: C.cyan },
  tickerText: { color: C.secondary, fontSize: 13, fontWeight: '700', letterSpacing: 1.4 },
  tickerToggle: { alignSelf: 'flex-start', paddingVertical: 6, paddingHorizontal: 12, borderRadius: 999, backgroundColor: C.card },
  tickerToggleText: { color: C.cyan, fontSize: 12, fontWeight: '600' },
  founder: { flexDirection: 'row', gap: 20, alignItems: 'flex-start' },
  founderEmblem: {
    width: 96, height: 96, borderRadius: 48,
    borderWidth: 3, borderColor: 'rgba(109,211,255,0.4)',
    alignItems: 'center', justifyContent: 'center',
    backgroundColor: 'rgba(109,211,255,0.05)',
  },
  founderQuote: { color: C.copy, fontSize: 19, lineHeight: 28, fontWeight: '600', fontStyle: 'italic', marginTop: 12 },
  founderSig: { color: C.cyan, fontSize: 13, fontWeight: '600', marginTop: 14 },
  final: { alignItems: 'center', paddingVertical: 48 },
  footer: { paddingHorizontal: 20, paddingTop: 32, gap: 12, alignItems: 'center' },
  footerTag: { color: C.subtle, fontSize: 13 },
  footerLinks: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 18, marginTop: 6 },
  footerLink: { color: C.secondary, fontSize: 13 },
  footerCopy: { color: C.subtle, fontSize: 12, marginTop: 8 },
});
