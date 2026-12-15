import React from 'react';
import { ResponsiveBar } from '@nivo/bar';
import gql from 'graphql-tag';
import { Query } from 'react-apollo';

const GET_HISTORIES_BY_ID = "getAllHistoryByID";
const get_all_history_by_id = gql`
    query getAllHistoryByID($historyId: ID) {
        getAllHistoryByID(historyId: $historyId)
    }`;

const formatLeftIndexString = function(peformerADMString) {
    if(peformerADMString.indexOf("ALIGN-ADM") > -1 ) {
        return ("Kitware: " + peformerADMString);
    } else if (peformerADMString.indexOf("TAD") > -1){
        return ("Parallax: " + peformerADMString);
    } else {
        return peformerADMString;
    }
}

const MyResponsiveBar = ({mappedArray, evalNumber}) => {
    // eval < 15 -> scoring range 0.0-1.0. eval >= 15 -> scoring range -∞-0
    const isNewScoring = evalNumber >= 15;

    let valueScaleConfig;
    if (isNewScoring) {
        // finds minimum score for group
        const scores = mappedArray.map(d => parseFloat(d['Average Alignment Score']));
        const minScore = Math.min(...scores);
        // add some padding below min score
        const paddedMin = minScore < 0 ? minScore * 1.1 : minScore - 0.1;
        valueScaleConfig = { type: 'linear', min: paddedMin, max: 0 };
    } else {
        valueScaleConfig = { type: 'linear', min: 0, max: 1 };
    }

    return (
        <div className="score-chart-container">
            <ResponsiveBar
                data={mappedArray}
                keys={['Average Alignment Score']}
                indexBy="performer"
                margin={{ top: 50, right: 50, bottom: 50, left: 160 }}
                padding={0.4}
                layout="horizontal"
                valueScale={valueScaleConfig}
                indexScale={{ type: 'band', round: true }}
                colors={['#00A0D2', "#999D5D"]}
                colorBy="index"
                borderColor={{ from: 'color', modifiers: [['darker', 1.6]] }}
                borderWidth={0.2}
                axisTop={null}
                axisRight={null}
                axisLeft={{ format: v => formatLeftIndexString(v) }}
                axisBottom={{
                    tickSize: 5,
                    tickPadding: 5,
                    tickRotation: 0,
                    legend: 'Alignment Score',
                    legendPosition: 'middle',
                    legendOffset: -10,
                }}
                labelSkipWidth={12}
                labelSkipHeight={12}
                labelTextColor="black"
                animate={true}
                motionStiffness={90}
                motionDamping={15}
            />
        </div>
    );
};

class ScoreChart extends React.Component {

    render() {
        return (
            <Query query={get_all_history_by_id} variables={{"historyId": this.props.testid}}>
            {
                ({ loading, error, data }) => {
                    if (loading) return <div>Stats loading, please wait...</div> 
                    if (error) throw error;
                    const chartData = data[GET_HISTORIES_BY_ID]?.filter((x) => x.evalNumber === this.props.evalNumber);
                    let admNameParameter = "ADM Name";
                    if(this.props.evalNumber > 2) {
                        admNameParameter = "adm_name";
                    }

                    let newScores = {};
                    chartData.map((item) => {
                        let performer = item.adm_name || item.history?.[0]?.parameters?.[admNameParameter];
                        if (!performer) {
                            performer = item.history?.[1]?.parameters?.[admNameParameter];
                        }
                        const prevPerformerData = newScores[performer] || { total: 0, count: 0 };
                        newScores[performer] = {
                            total: prevPerformerData.total + item.history[item.history.length - 1].response.score,
                            count: prevPerformerData.count + 1,
                        };

                        return newScores;
                    });

                    const mappedArray = Object.entries(newScores).map(([performer, { total, count }]) => ({
                        performer,
                        "Average Alignment Score": count !== 0 ? (total / count).toFixed(4) : 0
                    }));

                    mappedArray.sort((a, b) => (a.performer > b.performer) ? -1 : 1);
                    return (
                        <div className="flex-chart-center">
                            <div className="results-chart-container">
                                <MyResponsiveBar mappedArray={mappedArray} evalNumber={this.props.evalNumber}/>
                            </div>
                        </div>

                    )
                }
            }
            </Query>
        );
    }
}

export default ScoreChart;