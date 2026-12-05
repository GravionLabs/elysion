namespace Elysion.BusinessBackend.Api.Onboarding;

/// <summary>
/// The first run of a new person (#960): whether they get a sample board, "Welcome to Elysion", the first time they see their
/// board list. An administrator turns it off with <c>SAMPLE_BOARD_ENABLED=false</c>.
/// </summary>
public sealed class OnboardingOptions
{
    public const string SampleBoardEnabledSetting = "SAMPLE_BOARD_ENABLED";

    public bool SampleBoardEnabled { get; set; } = true;
}
