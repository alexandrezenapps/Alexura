---
name: pollen-api-web-api
description: Use this skill when retrieving localized pollen data, five-day pollen forecasts, plant allergen information, health recommendations, or pollen condition heatmap tiles via the Google Maps Platform Pollen HTTP REST API.
license: Apache-2.0
metadata:
  version: 1.0.55
---

> [!IMPORTANT] **Core Dependency:** This skill requires active context from
> [google-maps-platform/SKILL.md](https://www.gstatic.com/googlemapsplatform-agent-skills/google-maps-platform/SKILL.md).

### Overview

Use this skill to integrate the Google Maps Platform Pollen API via HTTP REST
requests. This API provides localized pollen data, enabling applications to
request five-day forecasts of pollen indices, condition descriptions, and
actionable health recommendations for specific geographic coordinates.
Additionally, it provides detailed plant source profiles—including allergen
effects, cross-reaction details, and plant photo URLs—as well as color-coded
heatmap image tiles for visualizing pollen conditions across map coordinates and
zoom levels.

## Primary Orchestration Integration Workflow

Follow this multi-phase sequential integration checklist to compose features
robustly. For each phase, read the referenced capability sub-workflow file and
satisfy its *Evidence Checkpoint* before advancing.

### Phase 1: Feature Layer & Custom Enrichment (Supplemental)

#### Feature Module: Environment (Optional - Use-Case Dependent)

-   [ ] **Returns a five-day forecast of the pollen index for a specified
    geographic location via the Pollen API forecast endpoint.** Read
    [references/return-five-day-forecast-pollen-index-specified-geographic-location.md](https://www.gstatic.com/googlemapsplatform-agent-skills/pollen-api-web-api/references/return-five-day-forecast-pollen-index-specified-geographic-location.md).
    *Trigger Condition*: Use when the user wants to retrieve daily pollen index
    values and universal pollen indices (UPI) for a specific latitude and
    longitude over up to 5 days. *Evidence Checkpoint*: HTTP 200 OK response
    from the forecast:lookup endpoint containing dailyInfo objects with
    pollenTypeInfo and indexInfo data.
-   [ ] **Returns a five-day forecast of specific pollen plant sources, their
    indices, and allergen effects for a geographic location.** Read
    [references/return-five-day-forecast-pollen-plant-sources-and-effects-specified-geographic-location.md](https://www.gstatic.com/googlemapsplatform-agent-skills/pollen-api-web-api/references/return-five-day-forecast-pollen-plant-sources-and-effects-specified-geographic-location.md).
    *Trigger Condition*: Use when the user needs information about specific
    plant species contributing to pollen levels and their effects in a five-day
    forecast. *Evidence Checkpoint*: HTTP 200 OK response from the
    forecast:lookup endpoint containing plantInfo arrays within the dailyInfo
    forecast payload.
-   [ ] **Returns a five-day forecast of localized pollen condition descriptions
    and category summaries for a specified geographic location.** Read
    [references/return-five-day-forecast-pollen-condition-descriptions-specified-geographic-location.md](https://www.gstatic.com/googlemapsplatform-agent-skills/pollen-api-web-api/references/return-five-day-forecast-pollen-condition-descriptions-specified-geographic-location.md).
    *Trigger Condition*: Use when the user wants human-readable descriptions and
    category severity summaries of pollen conditions for a location. *Evidence
    Checkpoint*: HTTP 200 OK response from the forecast:lookup endpoint
    containing indexInfo with category and indexDescription fields.
-   [ ] **Returns detailed plant descriptions, seasonality, and allergen
    cross-reaction details for plant sources included in a pollen forecast.**
    Read
    [references/return-plant-descriptions-and-cross-reaction-details-sources-included-pollen-forecast.md](https://www.gstatic.com/googlemapsplatform-agent-skills/pollen-api-web-api/references/return-plant-descriptions-and-cross-reaction-details-sources-included-pollen-forecast.md).
    *Dependencies*:
    `["references/return-five-day-forecast-pollen-plant-sources-and-effects-specified-geographic-location.md"]` \
    *Trigger Condition*: Use when the user requests detailed botanical
    descriptions, appearance, season, or cross-reaction details for plants in a
    pollen forecast. *Evidence Checkpoint*: HTTP 200 OK response from the
    forecast:lookup endpoint with plantsDescription enabled, returning
    plantDescription objects containing crossReaction and botanical details.
-   [ ] **Returns URLs of photos for the plant sources included in a pollen
    forecast.** Read
    [references/return-ur-ls-photos-plant-sources-included-pollen-forecast.md](https://www.gstatic.com/googlemapsplatform-agent-skills/pollen-api-web-api/references/return-ur-ls-photos-plant-sources-included-pollen-forecast.md).
    *Dependencies*:
    `["references/return-plant-descriptions-and-cross-reaction-details-sources-included-pollen-forecast.md"]` \
    *Trigger Condition*: Use when the user wants to display or retrieve
    images/photo URLs of the allergenic plants returned in a pollen forecast.
    *Evidence Checkpoint*: HTTP 200 OK response from the forecast:lookup
    endpoint containing picture and pictureCloseup URLs inside the
    plantDescription object.
-   [ ] **Returns a five-day forecast of actionable health recommendations based
    on the pollen conditions and plant sources for a specified geographic
    location.** Read
    [references/return-five-day-forecast-health-recommendations-based-pollen-conditions-and-plant-sources-specified.md](https://www.gstatic.com/googlemapsplatform-agent-skills/pollen-api-web-api/references/return-five-day-forecast-health-recommendations-based-pollen-conditions-and-plant-sources-specified.md).
    *Dependencies*:
    `["references/return-five-day-forecast-pollen-index-specified-geographic-location.md"]` \
    *Trigger Condition*: Use when the user wants health advice or
    recommendations tailored to the forecasted pollen levels for a location.
    *Evidence Checkpoint*: HTTP 200 OK response from the forecast:lookup
    endpoint containing healthRecommendations arrays within pollenTypeInfo.
-   [ ] **Returns a PNG image file of a pollen conditions heatmap tile for a
    given pollen type, zoom level, and map tile (X, Y) coordinates.** Read
    [references/return-image-file-pollen-conditions-heatmap-tile-set-map-tile-coordinates-and-zoom-level.md](https://www.gstatic.com/googlemapsplatform-agent-skills/pollen-api-web-api/references/return-image-file-pollen-conditions-heatmap-tile-set-map-tile-coordinates-and-zoom-level.md).
    *Trigger Condition*: Use when the user wants to fetch or overlay color-coded
    pollen heatmap tiles (Tree, Grass, or Weed) on a map. *Evidence Checkpoint*:
    HTTP 200 OK response from the mapTypes/{mapType}/heatmapTiles/{zoom}/{x}/{y}
    endpoint returning a binary PNG image payload.
