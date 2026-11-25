import { SocialPlatform } from "@/lib/services/post";
import {
  IPublishingProvider,
  PublishingMode,
  getPublishingMode,
  ProviderConfigurationError,
} from "@/lib/publishing/provider";

export class ProviderRegistry {
  private static providers: Map<string, IPublishingProvider> = new Map();
  private static defaultMockProvider: IPublishingProvider | null = null;

  static getMode(): PublishingMode {
    return getPublishingMode();
  }

  static registerProvider(platform: SocialPlatform, provider: IPublishingProvider): void {
    const mode = getPublishingMode();
    if (mode === "live" && provider.isMock) {
      throw new ProviderConfigurationError(
        `Safety violation: Cannot register mock provider for "${platform}" when PUBLISHING_MODE=live.`
      );
    }
    this.providers.set(platform, provider);
  }

  static setDefaultMockProvider(provider: IPublishingProvider): void {
    const mode = getPublishingMode();
    if (mode === "live") {
      throw new ProviderConfigurationError(
        `Safety violation: Cannot set defaultMockProvider when PUBLISHING_MODE=live.`
      );
    }
    this.defaultMockProvider = provider;
  }

  static getProvider(platform: SocialPlatform): IPublishingProvider {
    const mode = getPublishingMode();
    const provider = this.providers.get(platform);

    if (mode === "live") {
      if (!provider) {
        throw new ProviderConfigurationError(
          `No live publishing provider registered for platform "${platform}" in PUBLISHING_MODE=live.`
        );
      }
      if (provider.isMock) {
        throw new ProviderConfigurationError(
          `Safety violation: Refusing to execute mock provider for "${platform}" in PUBLISHING_MODE=live.`
        );
      }
      return provider;
    }

    // Mock mode
    if (provider) {
      return provider;
    }
    if (this.defaultMockProvider) {
      return this.defaultMockProvider;
    }
    throw new ProviderConfigurationError(
      `No publishing provider registered for platform: "${platform}"`
    );
  }

  static hasLiveProvider(platform: SocialPlatform): boolean {
    const provider = this.providers.get(platform);
    return Boolean(provider && !provider.isMock);
  }

  static getRegisteredPlatforms(): Array<{ platform: string; isMock: boolean }> {
    return Array.from(this.providers.entries()).map(([platform, p]) => ({
      platform,
      isMock: p.isMock,
    }));
  }

  static clear(): void {
    this.providers.clear();
    this.defaultMockProvider = null;
  }
}
