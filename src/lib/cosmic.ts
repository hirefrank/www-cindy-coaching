import { createBucketClient } from '@cosmicjs/sdk';

const bucketSlug = import.meta.env.COSMIC_BUCKET_SLUG;
const readKey = import.meta.env.COSMIC_READ_KEY;

// The real site needs these keys, but PR preview deployments may not have them
// configured. Build without CMS content instead of failing the whole build;
// every fetch helper below falls back to `null` when the client is missing.
export const isCosmicConfigured = Boolean(bucketSlug && readKey);

if (!isCosmicConfigured) {
  console.warn(
    'Cosmic credentials are not set (COSMIC_BUCKET_SLUG / COSMIC_READ_KEY); building without CMS content.'
  );
}

export const cosmic =
  bucketSlug && readKey
    ? createBucketClient({ bucketSlug, readKey })
    : null;

// Helper function to get homepage content
export async function getHomepageContent() {
  try {
    if (!cosmic) return null;

    const response = await cosmic.objects.findOne({
      type: "homepage",
      slug: "homepage"
    }).props("slug,title,metadata,type")
    .depth(1);
    
    return response.object;
  } catch (error) {
    console.error('Error fetching homepage content from Cosmic:', error);
    return null;
  }
}

// Helper function to get footer content
export async function getFooterContent() {
  try {
    if (!cosmic) return null;

    const response = await cosmic.objects.findOne({
      type: "footer",
      slug: "footer"
    }).props("slug,title,metadata,type")
    .depth(1);
    
    return response.object;
  } catch (error) {
    console.error('Error fetching footer content from Cosmic:', error);
    return null;
  }
}

// Helper function to get global settings
export async function getGlobalSettings() {
  try {
    if (!cosmic) return null;

    const response = await cosmic.objects.findOne({
      type: "global-settings",
      slug: "global-settings"
    }).props("slug,title,metadata,type")
    .depth(1);
    
    return response.object;
  } catch (error) {
    console.error('Error fetching global settings from Cosmic:', error);
    return null;
  }
}

// Helper function to get contact page content
export async function getContactContent() {
  try {
    if (!cosmic) return null;

    const response = await cosmic.objects.findOne({
      type: "contact",
      slug: "contact"
    }).props("slug,title,metadata,type")
    .depth(1);
    
    return response.object;
  } catch (error) {
    console.error('Error fetching contact content from Cosmic:', error);
    return null;
  }
}

// Helper function to get about page content
export async function getAboutContent() {
  try {
    if (!cosmic) return null;

    const response = await cosmic.objects.findOne({
      type: "about",
      slug: "about"
    }).props("slug,title,metadata,type")
    .depth(1);
    
    return response.object;
  } catch (error) {
    console.error('Error fetching about content from Cosmic:', error);
    return null;
  }
}

// Helper function to get services page content
export async function getServicesContent() {
  try {
    if (!cosmic) return null;

    const response = await cosmic.objects.findOne({
      type: "services",
      slug: "services"
    }).props("slug,title,metadata,type")
    .depth(1);
     
    return response.object;
  } catch (error) {
    console.error('Error fetching services content from Cosmic:', error);
    return null;
  }
}

// Helper function to get testimonials (published only)
export async function getTestimonials() {
  try {
    if (!cosmic) return [];

    const response = await cosmic.objects.find({
      type: "testimonials",
      status: "published"
    }).props("slug,title,status,metadata")
    .sort("created_at");

    // Extra guard: ensure only published (API may return drafts if misconfigured)
    const objects = (response.objects || []).filter((obj: any) => obj.status === "published");
    // Sort by metadata.order if present, fallback to created order
    objects.sort((a: any, b: any) => {
      const aOrder = a.metadata?.order ?? 999;
      const bOrder = b.metadata?.order ?? 999;
      return Number(aOrder) - Number(bOrder);
    });
    return objects;
  } catch (error) {
    // No published testimonials is not an error — return empty so section hides
    return [];
  }
}