import { HomeDashboard } from "@/components/home/home-dashboard";
import type { SmsIngestionPorts } from "@/services/sms_service";

export interface HomeScreenProps {
  readonly ports?: SmsIngestionPorts;
}

export default function HomeScreen({ ports }: HomeScreenProps = {}) {
  return <HomeDashboard ports={ports} />;
}
