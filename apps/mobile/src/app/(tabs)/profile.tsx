import { useCallback, useEffect, useState } from 'react';
import { Image } from 'expo-image';
import { StyleSheet, TextInput, View } from 'react-native';
import { router } from 'expo-router';

import { useAuth, getAuthErrorMessage } from '@/auth/context';
import { ApiError, api } from '@/shared/api';
import { Avatar } from '@/components/ui/avatar';
import { StatCard } from '@/components/ui/stat-card';
import { Button, Card, Screen, Text } from '@/shared/components';
import { useTheme } from '@/hooks/use-theme';

type Achievement = {
  id: string;
  title: string;
  description: string;
  category: string;
  thresholds: number[];
  currentValue: number;
  unlockedTier: number;
  isFeatured: boolean;
};

type ProfileData = {
  id: string;
  displayName: string;
  username?: string;
  photoUrl?: string;
  createdAt?: string;
  equippedDecorationId?: string;
  role?: string;
  timesTop1Global?: number;
  hasCustomBanner?: boolean;
  bannerImageUrl?: string;
  isPremium?: boolean;
  bio?: string;
  currentStreak: number;
  longestStreak: number;
  lifetimeFocusMinutes: number;
  achievements: Achievement[];
  featuredAchievements: Achievement[];
  xp?: { totalXP: number; level: number };
};

const FRAME_PATHS: Record<string, string> = {
  frame_fire: '/decorations/frame_fire.svg',
  frame_crystal: '/decorations/frame_crystal.svg',
  frame_aura: '/decorations/frame_aura.svg',
  frame_nucleo: '/decorations/frame_nucleo.svg',
  frame_nature: '/decorations/frame_nature.svg',
  frame_electric: '/decorations/frame_electric.svg',
  frame_cosmic: '/decorations/frame_cosmic.svg',
  frame_diamond: '/decorations/frame_diamond.svg',
  frame_luna: '/decorations/frame_luna.svg',
  frame_prisma: '/decorations/frame_prisma.svg',
  frame_eclipse: '/decorations/frame_eclipse.svg',
  frame_sunset: '/decorations/EVENTs/PREMIUM/sun.png',
  frame_palm: '/decorations/EVENTs/PREMIUM/palm_tree.png',
  frame_hotel: '/decorations/EVENTs/PREMIUM/hote_synthwave.png',
  frame_premium_palm: '/decorations/EVENTs/PREMIUM/palm_tree.png',
  frame_premium_sunset: '/decorations/EVENTs/PREMIUM/sun.png',
  frame_premium_hotel: '/decorations/EVENTs/PREMIUM/hote_synthwave.png',
  frame_xmas_candy_cane: '/assets/seasons/christmas/frames/frame_xmas_candy_cane.png',
  frame_xmas_holly: '/assets/seasons/christmas/frames/frame_xmas_holly.png',
  frame_xmas_snowflake: '/assets/seasons/christmas/frames/frame_xmas_snowflake.png',
  frame_xmas_lights: '/assets/seasons/christmas/frames/frame_xmas_lights.png',
  frame_newyear_confetti: '/assets/seasons/newyear/frames/frame_newyear_confetti.png',
  frame_newyear_countdown: '/assets/seasons/newyear/frames/frame_newyear_countdown.png',
  frame_newyear_neon: '/assets/seasons/newyear/frames/frame_newyear_neon.png',
  frame_newyear_sparkler: '/assets/seasons/newyear/frames/frame_newyear_sparkler.png',
};

function frameUri(id?: string) {
  const path = id ? FRAME_PATHS[id] : undefined;
  const baseUrl = process.env.EXPO_PUBLIC_API_BASE_URL?.trim().replace(/\/+$/, '');
  return path && baseUrl ? `${baseUrl}${path}` : undefined;
}

function memberSince(value?: string) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'long', year: 'numeric' }).format(date);
}

function formatFocusMinutes(minutes: number) {
  const safeMinutes = Math.max(0, Math.floor(Number.isFinite(minutes) ? minutes : 0));
  const hours = Math.floor(safeMinutes / 60);
  const remainder = safeMinutes % 60;
  if (remainder === 0) return `${hours}h`;
  if (hours === 0) return `${remainder}min`;
  return `${hours}h ${remainder}min`;
}

export default function ProfileScreen() {
  const { signOutUser, user } = useAuth();
  const theme = useTheme();
  const [profile, setProfile] = useState<ProfileData | null>(null);
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [bio, setBio] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const loadProfile = useCallback(async () => {
    try {
      const result = await api.get<{ profile: ProfileData }>('/api/profile/data');
      setProfile(result.profile);
      setName(result.profile.displayName);
      setUsername(result.profile.username ?? '');
      setBio(result.profile.bio ?? '');
      setError('');
    } catch (loadError) {
      setError(loadError instanceof ApiError ? loadError.message : 'Não foi possível carregar seu perfil.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!user) return;
    const timer = setTimeout(() => void loadProfile(), 0);
    return () => clearTimeout(timer);
  }, [loadProfile, user]);

  async function saveProfile() {
    const displayName = name.trim();
    if (!displayName || busy) return;
    setBusy(true);
    setError('');
    try {
      await api.patch('/api/profile', {
        displayName,
        username: username.trim(),
        ...(profile?.isPremium ? { bio: bio.trim() } : {}),
      });
      await loadProfile();
    } catch (saveError) {
      setError(saveError instanceof ApiError ? saveError.message : 'Não foi possível atualizar seu perfil.');
    } finally {
      setBusy(false);
    }
  }

  async function toggleFeatured(achievement: Achievement) {
    if (!achievement.unlockedTier || busy) return;
    setBusy(true);
    setError('');
    try {
      await api.patch('/api/achievements', { achievementId: achievement.id });
      await loadProfile();
    } catch (toggleError) {
      setError(toggleError instanceof ApiError ? toggleError.message : 'Não foi possível atualizar os destaques.');
    } finally {
      setBusy(false);
    }
  }

  async function handleSignOut() {
    setBusy(true);
    setError('');
    try {
      await signOutUser();
    } catch (signOutError) {
      setError(getAuthErrorMessage(signOutError));
    } finally {
      setBusy(false);
    }
  }

  const unlockedAchievements = profile?.achievements.filter((achievement) => achievement.unlockedTier > 0).length ?? 0;

  return (
    <Screen>
      <View style={styles.heading}>
        <Text color={theme.accent} variant="eyebrow">CONTA</Text>
        <Text variant="title">Meu perfil</Text>
      </View>
      {__DEV__ ? (
        <Button onPress={() => router.push('/ui-playground')} title="Prévia do sistema visual" variant="quiet" />
      ) : null}

      <Card style={styles.card}>
        {profile?.hasCustomBanner && profile.bannerImageUrl ? (
          <Image
            accessibilityLabel={`Banner de ${profile.displayName}`}
            contentFit="cover"
            source={{ uri: profile.bannerImageUrl }}
            style={styles.banner}
          />
        ) : null}
        <View style={[styles.identity, profile?.hasCustomBanner && styles.identityOverBanner]}>
          <Avatar
            frameSource={frameUri(profile?.equippedDecorationId)}
            name={profile?.displayName || user?.displayName || 'Pessoa EnergyOS'}
            size={76}
            source={profile?.photoUrl}
          />
          <View style={styles.identityCopy}>
            <Text variant="heading">{profile?.displayName || user?.displayName || 'Pessoa EnergyOS'}</Text>
            {profile?.username ? <Text color={theme.textSecondary}>@{profile.username}</Text> : null}
            {profile?.createdAt ? <Text color={theme.textMuted} variant="caption">Membro desde {memberSince(profile.createdAt)}</Text> : null}
            {profile?.isPremium ? <Text color={theme.orange} variant="caption">ENERGYOS PREMIUM</Text> : null}
          </View>
        </View>
        {profile?.timesTop1Global ? (
          <Text color={theme.orange} variant="caption">🏆 1º lugar global · {profile.timesTop1Global} {profile.timesTop1Global === 1 ? 'vez' : 'vezes'}</Text>
        ) : null}
        {profile?.bio ? <Text color={theme.textSecondary}>{profile.bio}</Text> : null}
        <Text color={theme.textSecondary}>{user?.email}</Text>
        {profile?.xp ? (
          <View style={[styles.levelCard, { backgroundColor: theme.purpleBg, borderColor: theme.border }]}>
            <Text color={theme.purple} variant="caption">NÍVEL ATUAL</Text>
            <View style={styles.levelRow}>
              <Text color={theme.purple} variant="heading">Nível {profile.xp.level}</Text>
              <Text color={theme.textSecondary} variant="caption">{profile.xp.totalXP.toLocaleString('pt-BR')} XP</Text>
            </View>
          </View>
        ) : null}
        <TextInput
          accessibilityLabel="Nome de exibição"
          editable={!busy}
          maxLength={80}
          onChangeText={setName}
          placeholder="Seu nome"
          placeholderTextColor={theme.textMuted}
          style={[styles.input, { backgroundColor: theme.surfaceHover, borderColor: theme.border, color: theme.text }]}
          value={name}
        />
        <TextInput
          accessibilityLabel="Nome de usuário"
          autoCapitalize="none"
          editable={!busy}
          maxLength={20}
          onChangeText={setUsername}
          placeholder="Nome de usuário"
          placeholderTextColor={theme.textMuted}
          style={[styles.input, { backgroundColor: theme.surfaceHover, borderColor: theme.border, color: theme.text }]}
          value={username}
        />
        {profile?.isPremium ? (
          <TextInput
            accessibilityLabel="Bio"
            editable={!busy}
            maxLength={100}
            multiline
            onChangeText={setBio}
            placeholder="Fale um pouco sobre você…"
            placeholderTextColor={theme.textMuted}
            style={[styles.input, styles.bioInput, { backgroundColor: theme.surfaceHover, borderColor: theme.border, color: theme.text }]}
            value={bio}
          />
        ) : (
          <Text color={theme.textMuted} variant="caption">Bio é um benefício Premium.</Text>
        )}
        <Button
          disabled={!name.trim() || (
            name.trim() === profile?.displayName &&
            username.trim() === (profile?.username ?? '') &&
            (!profile?.isPremium || bio.trim() === (profile?.bio ?? ''))
          )}
          loading={busy}
          onPress={saveProfile}
          title="Salvar perfil"
          variant="secondary"
        />
        {error ? <Text accessibilityLiveRegion="polite" color={theme.red}>{error}</Text> : null}
        {loading ? <Text color={theme.textSecondary}>Carregando perfil…</Text> : null}
      </Card>

      {profile ? (
        <View style={styles.stats}>
          <StatCard color={theme.orange} label="Streak atual" value={profile.currentStreak} suffix=" dias" />
          <StatCard color={theme.orange} label="Maior sequência" value={profile.longestStreak} suffix=" dias" />
          <StatCard color={theme.accent} label="Conquistas" value={`${unlockedAchievements}/${profile.achievements.length}`} />
          <StatCard color={theme.purple} label="Foco na vida" value={formatFocusMinutes(profile.lifetimeFocusMinutes)} />
        </View>
      ) : null}

      <View style={styles.section}>
        <Text variant="sectionTitle">Destaques</Text>
        {profile?.featuredAchievements.length ? profile.featuredAchievements.map((achievement) => (
          <Card key={achievement.id} style={styles.achievement}>
            <Text color={theme.orange} variant="heading">✦</Text>
            <View style={styles.identityCopy}>
              <Text variant="label">{achievement.title} · nível {achievement.unlockedTier}</Text>
              <Text color={theme.textSecondary}>{achievement.description}</Text>
            </View>
            <Button disabled={busy} onPress={() => void toggleFeatured(achievement)} title="Remover" variant="quiet" />
          </Card>
        )) : (
          <Text color={theme.textSecondary}>Escolha conquistas desbloqueadas para mostrar no seu perfil.</Text>
        )}
        <Button onPress={() => router.push('/more/achievements')} title="Gerenciar conquistas" variant="secondary" />
      </View>

      <View style={styles.section}>
        <Text variant="sectionTitle">Sua jornada</Text>
        <Button onPress={() => router.push('/more/goals')} title="Metas" variant="secondary" />
        <Button onPress={() => router.push('/more/achievements')} title="Conquistas" variant="secondary" />
        <Button onPress={() => router.push('/more/reports')} title="Relatórios e consistência" variant="secondary" />
      </View>
      <View style={styles.section}>
        <Text variant="sectionTitle">Energia e recompensas</Text>
        <Button onPress={() => router.push('/more/league')} title="Liga" variant="secondary" />
        <Button onPress={() => router.push('/more/store')} title="Loja" variant="secondary" />
        <Button onPress={() => router.push('/more/garden')} title="Jardim" variant="secondary" />
      </View>
      <Card style={styles.card}>
        <Text variant="sectionTitle">Conta</Text>
        <Button onPress={() => router.push('/more/settings')} title="Configurações" variant="secondary" />
        <Button loading={busy} onPress={handleSignOut} title="Sair da conta" variant="secondary" />
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  heading: { gap: 10, paddingTop: 8 },
  card: { alignItems: 'stretch', gap: 12 },
  banner: { borderRadius: 14, height: 116, marginBottom: 4, width: '100%' },
  identity: { alignItems: 'center', flexDirection: 'row', gap: 12 },
  identityOverBanner: { marginTop: -12 },
  identityCopy: { flex: 1, gap: 4 },
  achievement: { alignItems: 'center', flexDirection: 'row', gap: 10 },
  section: { gap: 10 },
  stats: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  levelCard: { borderRadius: 14, borderWidth: 1, gap: 6, padding: 12 },
  levelRow: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between' },
  input: { borderRadius: 12, borderWidth: 1, minHeight: 48, paddingHorizontal: 14 },
  bioInput: { minHeight: 84, paddingTop: 12, textAlignVertical: 'top' },
});
