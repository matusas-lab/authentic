import { Image } from "expo-image";
import { Text, YStack } from "tamagui";
import { getBankLogoSource } from "@/constants/bank_logos";

export interface BankLogoAvatarProps {
  readonly bankId: number | null | undefined;
  readonly label: string;
  readonly size?: number;
}

export function BankLogoAvatar({
  bankId,
  label,
  size = 40,
}: BankLogoAvatarProps) {
  const source = getBankLogoSource(bankId);
  const initials = label.trim().slice(0, 2).toUpperCase() || "BK";

  return (
    <YStack
      w={size}
      h={size}
      rounded={999}
      bg="background-hover"
      borderColor="border-color"
      borderWidth={1}
      items="center"
      justify="center"
      overflow="hidden"
    >
      {source ? (
        <Image
          source={source}
          style={{ width: size, height: size, borderRadius: size / 2 }}
          contentFit="cover"
        />
      ) : (
        <Text
          color="color"
          fontSize={Math.max(11, Math.round(size * 0.34))}
          fontWeight="700"
        >
          {initials}
        </Text>
      )}
    </YStack>
  );
}
