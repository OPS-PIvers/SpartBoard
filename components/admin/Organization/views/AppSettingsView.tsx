import React from 'react';
import { tourAttr } from '@/config/tourAnchors';
import { Shield } from 'lucide-react';
import { useAuth } from '@/context/useAuth';
import { useStorage } from '@/hooks/useStorage';
import { ImagePicker } from '@/components/common/imagePicker/ImagePicker';
import { AccessFeatureRow } from '@/components/admin/access/AccessFeatureRow';
import { useGlobalPermissionsEditor } from '@/components/admin/access/useGlobalPermissionsEditor';

/** App-wide branding and policy, moved here from Global Settings (plan D2). */
export const AppSettingsView: React.FC = () => {
  const {
    getPermission,
    updatePermission,
    savePermission,
    saving,
    unsavedChanges,
    isSaved,
    showMessage,
    loading,
  } = useGlobalPermissionsEditor();
  const { appSettings, updateAppSettings } = useAuth();
  const { uploadAdminLogo, deleteAdminLogo } = useStorage();

  const savePickedLogo = async (url: string) => {
    try {
      await updateAppSettings({ logoUrl: url });
      showMessage('success', 'Logo updated successfully');
    } catch (error) {
      console.error('Error saving logo:', error);
      showMessage('error', 'Failed to upload logo');
    }
  };

  const handleRemoveLogo = async () => {
    try {
      await deleteAdminLogo();
      await updateAppSettings({ logoUrl: '' });
      showMessage('success', 'Logo removed successfully');
    } catch (error) {
      console.error('Error removing logo:', error);
      showMessage('error', 'Failed to remove logo');
    }
  };

  if (loading) {
    return <div className="py-12 text-center text-slate-600">Loading...</div>;
  }

  return (
    <div className="space-y-6">
      {/* Global Branding */}
      {
        <div className="bg-white border-2 border-slate-200 rounded-2xl p-6 mb-6 hover:border-brand-blue-light transition-all text-left">
          <div className="flex items-center gap-4 mb-6">
            <div className="bg-brand-blue-lighter p-3 rounded-xl text-brand-blue-primary">
              <Shield className="w-6 h-6" />
            </div>
            <h4 className="font-bold text-slate-800 text-lg">Custom Logo</h4>
          </div>

          <div className="max-w-md">
            <ImagePicker
              value={appSettings?.logoUrl}
              pasteScope="element"
              maxBytes={1024 * 1024}
              tourScope={{ type: 'admin.org', field: 'logo' }}
              tourOverrides={{
                upload: tourAttr('admin.org.upload-logo'),
                remove: tourAttr('admin.org.remove-logo'),
              }}
              upload={uploadAdminLogo}
              onChange={(url) => void savePickedLogo(url)}
              onRemove={() => void handleRemoveLogo()}
            />
          </div>
        </div>
      }

      <div className="border-y border-slate-200">
        <AccessFeatureRow
          featureId="org-admin-writes"
          permission={getPermission('org-admin-writes')}
          isSaved={isSaved('org-admin-writes')}
          isSaving={saving.has('org-admin-writes')}
          hasUnsaved={unsavedChanges.has('org-admin-writes')}
          onUpdate={(updates) => updatePermission('org-admin-writes', updates)}
          onSave={() => void savePermission('org-admin-writes')}
          showMessage={showMessage}
        />
      </div>
    </div>
  );
};
