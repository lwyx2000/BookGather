import React from "react";
import "./backupDialog.css";
import { backup } from "../../../utils/file/backup";
import { restore } from "../../../utils/file/restore";
import { Trans } from "react-i18next";
import { BackupDialogProps, BackupDialogState } from "./interface";
import Lottie from "react-lottie";
import animationSuccess from "../../../assets/lotties/success.json";
import packageInfo from "../../../../package.json";
import _ from "underscore";
import toast from "react-hot-toast";
const isElectron = false;
import { checkStableUpdate } from "../../../utils/request/common";
import DatabaseService from "../../../utils/storage/databaseService";

const successOptions = {
  loop: false,
  autoplay: true,
  animationData: animationSuccess,
  rendererSettings: {
    preserveAspectRatio: "xMidYMid slice",
  },
};
class BackupDialog extends React.Component<
  BackupDialogProps,
  BackupDialogState
> {
  constructor(props: BackupDialogProps) {
    super(props);
    this.state = {
      isBackup: "",
      currentDrive: "local",
      isDeveloperVer: false,
      isFinish: false,
    };
  }
  async componentDidMount() {
    let stableLog = await checkStableUpdate();
    if (packageInfo.version.localeCompare(stableLog.version) > 0) {
      this.setState({ isDeveloperVer: true });
    }
  }
  handleClose = () => {
    this.props.handleBackupDialog(false);
  };

  handleFinish = async () => {
    this.setState({ isFinish: true });
    this.props.handleLoadingDialog(false);
    this.showMessage("Execute successful");
    this.props.handleFetchBooks();
    setTimeout(() => {
      this.props.history.push("/manager/home");
    }, 1000);
  };
  showMessage = (message: string) => {
    toast(this.props.t(message));
  };
  handleBackup = async () => {
    let result = await backup("local");
    if (result) {
      this.handleFinish();
    } else {
      this.showMessage("Upload failed, check your connection");
    }
  };
  handleRestore = async () => {
    let result = await restore("local");
    if (result) {
      this.handleFinish();
    } else {
      this.showMessage("Download failed,network problem or no backup");
      this.props.handleLoadingDialog(false);
    }
  };
  render() {
    return (
      <div className="backup-page-container">
        {!this.state.isFinish ? (
          <div className="backup-page-option">
            <div className="backup-page-backup">
              <span
                className="icon-backup"
                onClick={() => {
                  this.setState({ isBackup: "yes" });
                  this.handleBackup();
                }}
              ></span>
              <div style={{ lineHeight: 1.0, fontSize: 15 }}>
                <Trans>Backup to</Trans>
                <select
                  name=""
                  className="backup-source-dropdown"
                >
                  {<option value="local" className="lang-setting-option">{this.props.t("Local")}</option>}
                </select>
              </div>
            </div>
            <div className="backup-page-backup">
              <span
                className="icon-restore"
                onClick={(event) => {
                  if (!isElectron) {
                    event.preventDefault();
                    toast(
                      this.props.t(
                        "BookGather's web version are limited by the browser, for more powerful features, please download the desktop version."
                      )
                    );
                    return;
                  }
                  this.setState({ isBackup: "no" });
                  this.handleRestore();
                }}
              ></span>
              <div style={{ lineHeight: 1.0, fontSize: 15 }}>
                <Trans>Restore from</Trans>
                <select
                  name=""
                  className="backup-source-dropdown"
                >
                  {<option value="local" className="lang-setting-option">{this.props.t("Local")}</option>}
                </select>
              </div>
            </div>
          </div>
        ) : (
          <div className="backup-page-finish-container">
            <div className="backup-page-finish">
              <Lottie options={successOptions} height={80} width={80} />
              <div className="backup-page-finish-text">
                <Trans>
                  {this.state.isBackup === "yes"
                    ? "Backup successful"
                    : "Restore successful"}
                </Trans>
              </div>
            </div>
          </div>
        )}
        <div
          className="backup-page-close-icon"
          onClick={() => {
            this.handleClose();
          }}
        >
          <span className="icon-close backup-close-icon"></span>
        </div>
      </div>
    );
  }
}

export default BackupDialog;
