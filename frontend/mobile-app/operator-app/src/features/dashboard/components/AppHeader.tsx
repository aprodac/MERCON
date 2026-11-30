import React from 'react';
import { Image, Text, View, TouchableOpacity, Alert } from 'react-native';
import { LogOut, Menu } from 'lucide-react-native';
import { NotificationButton } from './NotificationButton';
import { useAuth } from '@mercon/mobile-shared/lib/auth-context';
import { Colors } from '@mercon/mobile-shared/theme/tokens';

interface AppHeaderProps {
  logoSource: number;
  logoSize?: number;
  greeting: string;
  userName: string;
  role?: string | null;
  unreadNotifications: number;
  onNotificationPress?: () => void;
  onMenuPress?: () => void;
  className?: string;
}

export function AppHeader({
  logoSource, logoSize = 48, greeting, userName, role, unreadNotifications, onNotificationPress, onMenuPress, className,
}: AppHeaderProps) {
  const { signOut } = useAuth();

  const handleSignOut = () => {
    Alert.alert('Sign Out', 'Are you sure you want to sign out and return to the login screen?', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Sign Out', style: 'destructive', onPress: () => signOut() },
    ]);
  };

  return (
    <View className={`flex-row items-center justify-between ${className ?? ''}`}>
      <View className="flex-row items-center gap-3">
        <Image
          source={logoSource}
          resizeMode="contain"
          className="rounded-xl"
          style={{ width: logoSize, height: logoSize }}
        />
        <View>
          <View className="flex-row items-center gap-1.5">
            <Text className="text-xs text-gray-500">{greeting}</Text>
            {role ? (
              <View className="rounded-full px-2 py-0.5 border" style={{ backgroundColor: Colors.primaryLight, borderColor: `${Colors.primary}33` }}>
                <Text className="text-[10px] font-extrabold uppercase tracking-wider" style={{ color: Colors.primary }}>
                  {role}
                </Text>
              </View>
            ) : null}
          </View>
          <Text className="text-lg font-extrabold text-[#3E3C3D]">{userName}</Text>
        </View>
      </View>

      <View className="flex-row items-center gap-2">
        <NotificationButton unreadCount={unreadNotifications} onPress={onNotificationPress} />
        {onMenuPress && (
          <TouchableOpacity
            onPress={onMenuPress}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel="Open sidebar menu"
            className="h-10 w-10 items-center justify-center rounded-full bg-gray-100"
          >
            <Menu size={20} color={Colors.charcoal} strokeWidth={2.2} />
          </TouchableOpacity>
        )}
        <TouchableOpacity
          onPress={handleSignOut}
          activeOpacity={0.8}
          className="h-10 w-10 items-center justify-center rounded-full bg-gray-100"
        >
          <LogOut size={18} color={Colors.primary} strokeWidth={2.2} />
        </TouchableOpacity>
      </View>
    </View>
  );
}
