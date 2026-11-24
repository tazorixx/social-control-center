import { SocialPlatform } from "@/lib/services/post";
import { IPublishingProvider } from "@/lib/publishing/provider";

export class ProviderRegistry {
  private static providers: Map<string, IPublishingProvider> = new Map();
  private static defaultMockProvider: IPublishingProvider | null = null;

  static registerProvider(platform: SocialPlatform, provider: IPublishingProvider): void {
    this.providers.set(platform, provider);
  }

  static setDefaultMockProvider(provider: IPublishingProvider): void {
    this.defaultMockProvider = provider;
  }

  static getProvider(platform: SocialPlatform): IPublishingProvider {
    const provider = this.providers.get(platform);
    if (provider) {
      return provider;
    }
    if (this.defaultMockProvider) {
      return this.defaultMockProvider;
    }
    throw new Error(`No publishing provider registered for platform: "${platform}"`);
  }

  static clear(): void {
    this.providers.clear();
    this.defaultMockProvider = null;
  }
}
